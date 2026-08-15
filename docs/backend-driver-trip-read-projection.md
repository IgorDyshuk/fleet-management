# Backend: водительская проекция `driverTrip` для команд рейса

Статус: обязательная доработка backend для подключения команд мобильного водителя
Дата: 14 августа 2026 года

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

## 7. Проверки backend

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

## 8. Критерий готовности для mobile

Frontend можно считать подключённым к командной логике водителя, когда на
реальном сервере пройдёт сценарий:

```text
GET /orders → driverTrip.id/version
→ accept (для urgent)
→ transition departed_to_pickup
→ GET /orders с новой driverTrip.version
```

До выполнения этого критерия мобильное приложение не должно обходить проблему
подстановкой идентификаторов других сущностей.
