# Backend: `driverTrip` в водительской read-проекции и восстановление после повторного входа

Статус: **P0 — обязательная серверная доработка.** Без неё водитель видит
начатый рейс, но не может безопасно продолжить его после logout/login.
Дата: 1 сентября 2026 года

Связанный основной контракт: [backend-driver-trip-command-contract.md](./backend-driver-trip-command-contract.md).

## 1. Проблема

Мобильное приложение уже вызывает правильные endpoint-ы водительского рейса:

```text
POST /api/v1/driver/trips/{tripId}/accept
POST /api/v1/driver/trips/{tripId}/reject
POST /api/v1/driver/trips/{tripId}/vehicle-problem
POST /api/v1/driver/trips/{tripId}/transition
```

Но текущая водительская проекция заказа не возвращает `tripId` и версию
конкретного `DriverTrip`. Поэтому приложение может показать карточку заказа,
но не может безопасно выполнить действие, например «Виїхав на подачу».

Сейчас пользователь получает сообщение:

```text
Сервер не передав ідентифікатор рейсу для оновлення статусу.
```

Это не ошибка UI и не должно исправляться подстановкой другого ID на мобильной
стороне.

### Подтверждённый симптом

В реальном сценарии водитель повторно входит в приложение с уже активной
сменой и рейсом на этапе `departed_to_pickup`. Карточка рейса восстанавливается
из `GET /api/v1/orders`, но при нажатии «Прибув на подачу» mobile не располагает
парой `DriverTrip.id` + `DriverTrip.version` и отклоняет команду.

В опубликованном OpenAPI поле `DriverOrder.driverTrip` уже заявлено как поле
ответа, однако оно допускает `null`. Для **активного рейса текущего водителя**
это не допустимое нормальное состояние, а нарушенный серверный invariant.
Nullable в схеме нужно сохранить для заказов, которые не образуют активный
рейс данного водителя; семантическое правило для активного рейса — `non-null`.

Mobile временно делает дополнительный `GET /api/v1/orders/{orderId}`, если
list-ответ не содержит identity. Это только безопасная compatibility-попытка,
не замена backend-исправления: detail-ответ обязан вернуть ту же актуальную
identity, а сервер не должен рассчитывать на дополнительный запрос клиента.

## 2. Что нужно реализовать

Для каждого заказа, который виден **текущему водителю** и назначен на борт его
**активной смены**, добавить в ответы:

```http
GET /api/v1/orders
GET /api/v1/orders/{orderId}
```

поле `driverTrip`:

```json
{
  "id": "order-uuid",
  "publicNumber": "PF-2026-000002",
  "status": "assigned",
  "workflowStatus": "departed_to_pickup",
  "activeAssignment": {
    "id": "assignment-uuid",
    "vehicleId": "vehicle-uuid",
    "status": "confirmed"
  },
  "driverTrip": {
    "id": "driver-trip-uuid",
    "version": 9,
    "status": "departed_to_pickup"
  }
}
```

### Обязательные правила поля

- `driverTrip.id` — UUID сущности `DriverTrip`;
- это **не** `order.id`;
- это **не** `activeAssignment.id`;
- `driverTrip.version` — версия `DriverTrip`, а не заказа, назначения, борта
  или смены;
- `driverTrip.status` — актуальный статус командной сущности `DriverTrip`.
  Он обязателен для активного рейса: mobile использует его как источник этапа,
  если `order.tripStage` отстаёт от командной проекции после перехода;
- оба значения возвращаются одной согласованной read-проекцией;
- поле предназначено только для водительской роли;
- данные клиента до принятия срочного заказа остаются скрытыми по существующим
  правилам роли.

### Инвариант активного рейса

Пусть `actor` — водитель из Bearer token, а `activeShift` — его незавершённая
смена. Для каждого заказа, который одновременно:

1. имеет незакрытое назначение на `activeShift.vehicleId`;
2. связан с фактическим `DriverTrip` этого водителя и этой смены;
3. находится в одном из commandable статусов `pending_driver`, `assigned`,
   `accepted`, `departed_to_pickup`, `arrived_pickup` или
   `departed_to_destination`;

оба read-endpoint’а обязаны вернуть один и тот же non-null snapshot:

```text
GET /api/v1/orders
GET /api/v1/orders/{orderId}
→ driverTrip = { id, version, status }
```

`id`, `version` и `status` читаются из одной записи `DriverTrip` в той же
консистентной read-модели, а не собираются из `Order.version`, assignment или
текущей карточки борта. Нельзя вернуть `id` одного рейса и `version` другого.

## 3. Когда `driverTrip` нужно и не нужно возвращать

| Состояние | `driverTrip` в водительском `GET /orders` | Причина |
| --- | --- | --- |
| Плановый заказ на активном борту, ожидает начала | Да | Водителю потребуется перейти к выполнению. |
| Срочный заказ `pending_driver` | Да | Нужен для `accept`, `reject` или `vehicle-problem`. |
| Срочный заказ после `accept` | Да | Нужен для последовательных переходов выполнения. |
| Заказ в `departed_to_pickup` / `arrived_pickup` / `departed_to_destination` | Да | Нужен для следующего перехода рейса. |
| Завершённый, отменённый, отклонённый или снятый с борта рейс | Нет | Это уже не активное действие водителя. |
| Заказ другого борта или водителя без активной смены | Нет | Нельзя раскрывать или давать командный ID чужого рейса. |

## 4. Почему нельзя использовать ID заказа или назначения

Следующие значения нельзя передавать в маршрут `/driver/trips/{tripId}/*`:

```text
order.id
activeAssignment.id
vehicleId
shiftId
```

Они относятся к другим сущностям. Подстановка приводит либо к `404`, либо к
опасному неверному переходу статуса. Мобильный клиент специально блокирует
команду, если `driverTrip.id` или `driverTrip.version` отсутствуют.

## 5. Командный сценарий после доработки

1. Водитель открывает активную смену.
2. `GET /api/v1/orders` возвращает заказ и
   `driverTrip: { id, version, status }`.
3. Для срочного заказа:
   - приложение вызывает `POST /driver/trips/{driverTrip.id}/accept` или
     `reject` с `expectedVersion: driverTrip.version`;
   - после `accept` backend возвращает обновлённую проекцию с новой версией
     `driverTrip`.
4. Для принятого или планового заказа приложение вызывает:

```http
POST /api/v1/driver/trips/{driverTrip.id}/transition
```

```json
{
  "stage": "departed_to_pickup",
  "occurredAt": "2026-08-15T13:20:00.000Z",
  "expectedVersion": 9
}
```

5. Backend проверяет владельца рейса, активную смену и допустимость следующего
   этапа, применяет изменение атомарно и возвращает новую версию `driverTrip`.

`Idempotency-Key` остаётся обязательным заголовком всех изменяющих команд.

## 6. Изменения OpenAPI

В схеме `DriverOrder` нужно объявить поле:

```yaml
driverTrip:
  type: object
  nullable: true
  required:
    - id
    - version
    - status
  properties:
    id:
      type: string
      format: uuid
      description: UUID сущности DriverTrip для /api/v1/driver/trips/{id}/*
    version:
      type: integer
      minimum: 1
      description: Версия DriverTrip для expectedVersion команд водителя
    status:
      type: string
      description: Актуальный статус DriverTrip для отображения следующего этапа
```

`driverTrip` может быть `null` только если заказ не образует активного рейса
текущего водителя. Для активного назначения на борт активной смены водителя
`null` недопустим.

Успешные ответы `accept` и `transition` также должны возвращать актуальную
проекцию с новым `driverTrip.version` и `driverTrip.status`. Иначе следующая
команда будет выполнена со старой версией либо экран покажет неправильный этап
и законно получит `409 VERSION_CONFLICT` или `422 INVALID_TRIP_TRANSITION`.

## 7. Серверная реализация и восстановление уже начатых рейсов

### 7.1. Создание и сохранение связи

`DriverTrip` должен быть создан в той же транзакции, в которой backend создаёт
или подтверждает назначение заказа на борт активной смены. В этой транзакции
фиксируются минимум:

```text
driver_trip.id
driver_trip.order_id
driver_trip.assignment_id
driver_trip.vehicle_id
driver_trip.shift_id
driver_trip.driver_id
driver_trip.status
driver_trip.version
```

Связь должна переживать logout/login, перезапуск приложения и повторное чтение
списка. Нельзя создавать новый `DriverTrip` при каждом `GET /orders`: это
сломает optimistic version, идемпотентность и аудит.

При построении водительского `DriverOrder` сервер сначала определяет actor и
его активную смену, затем загружает только соответствующий этой смене активный
`DriverTrip` и кладёт его summary в `driverTrip`. Не использовать для этого
постоянное закрепление водителя за бортом: водитель определяется активной
сменой.

### 7.2. Repair/backfill для уже активных заказов

До выкладки исправления в базе могут существовать активные назначения без
связанного `DriverTrip`. Нужен идемпотентный repair job/migration:

1. Найти незакрытые assignment на борту с активной сменой и заказом в
   commandable статусе.
2. Найти существующий `DriverTrip` по исторической связи order + assignment +
   shift. Если он есть — восстановить relation/read projection, не меняя его
   `id`, `version` или status.
3. Если trip отсутствует, но исполнитель однозначно определяется из активной
   смены и assignment, создать **один** `DriverTrip` в корректном статусе в
   транзакции и записать audit/data-repair событие.
4. Если исполнитель либо stage неоднозначны, не фабриковать trip в read-path.
   Зафиксировать invariant violation для ручного data repair; такой заказ не
   должен возвращаться водителю как commandable без действительного trip.
5. Добавить уникальную защиту от дублей для активной связи, например
   `(order_id, assignment_id)` или эквивалентный доменный invariant.

Migration повторно запускаема: она не создаёт второй trip и не увеличивает
версию уже существующего рейса.

### 7.3. Согласованность команд и read-модели

`accept`, `reject`, `vehicle-problem` и `transition` после commit обязаны
обновить ту же read-проекцию. Следующий `GET /orders` или `GET /orders/{id}`
сразу после команды возвращает новую `driverTrip.version` и `driverTrip.status`.
Это особенно важно после восстановления сессии: клиент не хранит командную
identity как источник истины между login-сессиями.

## 8. Проверки backend

Перед передачей frontend должны проходить следующие интеграционные проверки:

1. Создать активную смену водителя на борту.
2. Назначить на этот борт плановый заказ.
3. Проверить водительский `GET /orders`:
   - есть `driverTrip.id`;
   - ID не равен `order.id` и `activeAssignment.id`;
   - есть положительная `driverTrip.version`.
4. Вызвать `transition` с этими `id` и `version`; убедиться, что переход
   выполнен и в ответе версия рейса увеличилась.
5. Назначить срочный заказ и проверить наличие `driverTrip` в состоянии
   `pending_driver`.
6. Вызвать `accept`, затем повторно запросить список: рейс всё ещё имеет
   `driverTrip`, но с актуальной версией.
7. Проверить, что `reject` после принятия срочного заказа отклоняется с
   `URGENT_REJECT_NOT_ALLOWED` и не меняет заказ, рейс и смену.
8. Отменить либо завершить рейс: следующий водительский `GET /orders` больше
   не возвращает этот `driverTrip` как активный.
9. Авторизоваться другим водителем: его список не содержит `driverTrip` чужого
   рейса и команда с чужим ID получает `DRIVER_TRIP_FORBIDDEN`.

10. **Регрессия повторного входа:**
    1. Водитель начинает выполнение: `departed_to_pickup`.
    2. Полностью завершить его мобильную сессию (logout либо удалить access и
       refresh token на клиенте), не завершая shift/assignment/trip.
    3. Войти тем же водителем и запросить `GET /api/v1/shifts/current`,
       `GET /api/v1/orders` и `GET /api/v1/orders/{orderId}`.
    4. В обоих Order-ответах проверить одинаковые non-null `driverTrip.id`,
       положительную `driverTrip.version` и status `departed_to_pickup`.
    5. Выполнить
       `POST /api/v1/driver/trips/{driverTrip.id}/transition` с
       `stage=arrived_pickup` и этой версией.
    6. Получить успешный ответ с тем же `driverTrip.id`, увеличенной версией и
       status `arrived_pickup`.

11. **Несоответствие list/detail:** искусственно воспроизвести старую ошибку,
    когда list не заполняет relation. Тест должен падать до исправления:
    `GET /orders` и `GET /orders/{id}` обязаны отдавать идентичный summary для
    одного активного рейса; нельзя исправить только один endpoint.

12. **Repair migration:** подготовить активный order без связанного trip,
    запустить job дважды и проверить, что создан ровно один trip; после login
    водитель продолжает рейс, а audit фиксирует repair.

## 9. Критерий готовности для mobile

Frontend можно считать подключённым к командной логике водителя, когда на
реальном сервере пройдёт сценарий:

```text
active shift + started trip
→ logout/login тем же водителем
→ GET /orders и GET /orders/{id} с одинаковым driverTrip.id/version/status
→ transition arrived_pickup
→ GET /orders с новой driverTrip.version
```

До выполнения этого критерия мобильное приложение не должно обходить проблему
подстановкой идентификаторов других сущностей.
