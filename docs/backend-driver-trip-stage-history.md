# Backend: история этапов рейса, подтверждённых водителем

**Приоритет:** P1 — операционная прозрачность заказа для водителя, диспетчера,
логиста и администратора
**Дата:** 8 сентября 2026 года
**Область:** `DriverTrip`, команды водителя и
`GET /api/v1/orders/{orderId}/history`

## 1. Проблема

История заказа сейчас способна показать общий статус заказа:

```text
assigned → in_progress → completed
```

Но этот статус не описывает ход рейса. После первого подтверждения водителя
несколько разных действий имеют один и тот же общий статус заказа
`in_progress`:

```text
Очікує виїзду
  → Прямує на подачу
  → На місці подачі
  → Прямує до доставки
  → Рейс завершено
```

Поэтому запись вида `statusAtChange: "in_progress"` не позволяет интерфейсу
показать, **какой именно этап водитель подтвердил и из какого состояния он
перешёл**. Это не может быть достоверно вычислено mobile-клиентом по текущему
состоянию заказа: после следующей команды прошлый этап уже утрачен.

## 2. Цель

Для каждого успешного перехода `DriverTrip` backend обязан сохранить и вернуть
в истории заказа отдельное audit-событие с предыдущим и новым этапом рейса,
автором-водителем и временем подтверждения.

Пример ожидаемого результата в UI:

```text
Статус рейсу змінено
Test Driver

Було:  Очікує виїзду
Стало: Прямує на подачу
```

Это относится к истории одного заказа и должно быть видно всем ролям, которым
разрешено читать этот заказ: `driver` (только свой заказ), `dispatcher`,
`logist`, `admin`.

## 3. Не смешивать два вида статусов

| Сущность | Поле | Назначение | Пример |
| --- | --- | --- | --- |
| Заказ | `status` | Укрупнённый клиентский статус заказа | `assigned`, `in_progress`, `completed` |
| Рейс водителя | `DriverTrip.status` / `Order.tripStage` | Детальный операционный этап выполнения | `departed_to_pickup`, `arrived_pickup` |

`statusAtChange` оставить в истории как снимок общего статуса заказа для
совместимости. Он **не заменяет** `before` и `after` для этапа рейса.

Каноническое имя history-поля для нового события: `tripStage`.
Не использовать для этого поле `status`, `workflowStatus`, произвольный текст
или локализованные строки.

## 4. Допустимые этапы и отображаемые значения

API передаёт стабильные machine values, а mobile локализует их. Соответствие
для текущего украинского интерфейса:

| `tripStage` | Текст в приложении |
| --- | --- |
| `assigned` | `Очікує виїзду` |
| `departed_to_pickup` | `Прямує на подачу` |
| `arrived_pickup` | `На місці подачі` |
| `departed_to_destination` | `Прямує до доставки` |
| `completed` | `Рейс завершено` |

Служебные состояния `pending_driver`, `accepted`, `rejected`, `reassignment`
и `cancelled` не должны подменять этапы обычного маршрута. Если позже
понадобится история решений по срочному рейсу или отмены, для них нужно
отдельное типизированное событие с собственной бизнес-семантикой.

## 5. Новый публичный history-контракт

Расширить ответ существующего endpoint:

```http
GET /api/v1/orders/{orderId}/history?limit=50&cursor={opaqueCursor}
Authorization: Bearer <access-token>
```

### 5.1. Тип события

Добавить в enum `type` обоих DTO:

```text
DispatcherOrderHistoryEntry.type
DriverOrderHistoryEntry.type
```

новое значение:

```text
trip_stage_changed
```

`trip_stage_changed` использовать только для фактического изменения этапа
рейса. Не выдавать его для обычного редактирования заказа, назначения борта
или смены общего статуса `Order.status`.

### 5.2. Тип change

Добавить в enum `field` обоих DTO:

```text
OrderFieldHistoryChange.field
DriverOrderFieldHistoryChange.field
```

новое значение:

```text
tripStage
```

Для `field = "tripStage"` обязательны:

- `before` — предыдущий этап из таблицы раздела 4;
- `after` — новый этап из таблицы раздела 4;
- оба значения — строки и не равны друг другу.

Поля `before` и `after` нельзя возвращать как `null` для перехода, выполненного
через `POST /api/v1/driver/trips/{tripId}/transition`.

### 5.3. Пример ответа

```json
{
  "data": [
    {
      "id": "a1f1c6a0-0100-4a02-b55c-77f839426a5c",
      "orderId": "e5855f4d-3f2e-4293-b2d4-4a2214c1ddca",
      "type": "trip_stage_changed",
      "summary": "Водій підтвердив виїзд на подачу",
      "actor": {
        "id": "d9eb324c-71b0-4a57-8b8f-75a9e430d7c7",
        "name": "Test Driver",
        "role": "driver"
      },
      "occurredAt": "2026-09-08T10:30:00.000Z",
      "statusAtChange": "in_progress",
      "versionBefore": 12,
      "versionAfter": 13,
      "changes": [
        {
          "field": "tripStage",
          "before": "assigned",
          "after": "departed_to_pickup"
        }
      ]
    }
  ],
  "meta": {
    "requestId": "f3b37687-4d0e-4881-9179-2b439173ef92",
    "hasMore": false,
    "nextCursor": null
  }
}
```

`summary` — только вспомогательная читаемая подпись. Mobile не должен
извлекать из неё статусы; источником правды остаётся `changes[0]`.

## 6. Когда создавать событие

Создавать один `trip_stage_changed` после каждого успешного вызова:

```http
POST /api/v1/driver/trips/{tripId}/transition
```

Цепочка допустимых переходов:

```text
assigned
  → departed_to_pickup
  → arrived_pickup
  → departed_to_destination
  → completed
```

Примеры сохраняемых changes:

| Команда водителя | `before` | `after` |
| --- | --- | --- |
| «Виїхав на подачу» | `assigned` | `departed_to_pickup` |
| «Прибув на подачу» | `departed_to_pickup` | `arrived_pickup` |
| «Виїхав до місця доставки» | `arrived_pickup` | `departed_to_destination` |
| «Завершив рейс» | `departed_to_destination` | `completed` |

Не создавать новое history-событие при:

- `GET /api/v1/orders`, `GET /api/v1/orders/{id}` или чтении истории;
- отклонённой команде (чужой рейс, недопустимый этап, старая версия);
- повторе уже успешно выполненной команды с тем же `Idempotency-Key`;
- no-op, когда `before === after`.

## 7. Транзакционность, время и идемпотентность

Успешный `transition` должен в **одной транзакции**:

1. Проверить Bearer-пользователя, принадлежность рейса его активной смене,
   `expectedVersion` и допустимый следующий этап.
2. Зафиксировать текущий `DriverTrip.status` как `before`.
3. Изменить `DriverTrip.status` и связанную проекцию заказа
   (`tripStage`, `workflowStatus`, при необходимости общий `status`).
4. Увеличить версии сущностей по существующим правилам.
5. Создать одно audit-событие `trip_stage_changed` с actor текущего водителя.
6. Записать outbox/notification только после успешного commit.

`occurredAt` должен соответствовать подтверждённому времени перехода:

- использовать переданный `occurredAt`, если он валиден и входит в допустимое
  серверное окно;
- иначе возвращать `400` с машиночитаемым кодом ошибки;
- не принимать произвольное будущее время и не позволять подменить автора;
- для сортировки истории применять уже согласованный ключ
  `occurredAt DESC, id DESC`.

Повтор той же команды с тем же `Idempotency-Key` возвращает исходный успешный
результат и **не создаёт второе событие**. История никогда не должна получать
дубликат из-за retry мобильного клиента или сетевого таймаута.

## 8. Права доступа и роль автора

В событии всегда сохранять snapshot автора:

```json
"actor": {
  "id": "driver-uuid",
  "name": "Ім'я водія на момент дії",
  "role": "driver"
}
```

- `driver` может читать историю только заказов своей активной или завершённой
  работы в рамках существующего role-safe scope;
- `dispatcher`, `logist` и `admin` получают то же событие и те же значения
  `before`/`after` для разрешённого им заказа;
- права на чтение текущего профиля водителя не должны удалять имя автора из
  уже сохранённого audit-события;
- сервер определяет автора только по access token, не из request body.

## 9. Данные, созданные до доработки

Не создавать вымышленные исторические этапы. Старые записи можно дополнить
только если в базе есть надёжный неизменяемый источник с точным предыдущим,
новым этапом, временем и водителем.

Если такого источника нет, старые события оставить без `tripStage`; новая
история начнётся с момента релиза. Нельзя восстанавливать последовательность
по текущему `DriverTrip.status`, потому что это исказит аудит.

## 10. OpenAPI

Обновить OpenAPI и примеры:

1. В `DispatcherOrderHistoryEntry.type` и `DriverOrderHistoryEntry.type`
   добавить `trip_stage_changed`.
2. В `OrderFieldHistoryChange.field` и
   `DriverOrderFieldHistoryChange.field` добавить `tripStage`.
3. Описать ограничения значений `before` и `after` для этого поля как enum из
   раздела 4; если генератор OpenAPI не позволяет conditional schema,
   добавить отдельную схему `DriverTripStageHistoryChange` в `oneOf`.
4. Добавить пример из раздела 5.3 для обоих role-safe вариантов истории.
5. Явно зафиксировать, что `statusAtChange` — общий статус заказа, а
   `changes[field=tripStage]` — детальный этап рейса.

Предпочтительный строгий вариант схемы:

```yaml
DriverTripStageHistoryChange:
  type: object
  required: [field, before, after]
  properties:
    field:
      type: string
      enum: [tripStage]
    before:
      type: string
      enum: [assigned, departed_to_pickup, arrived_pickup, departed_to_destination, completed]
    after:
      type: string
      enum: [assigned, departed_to_pickup, arrived_pickup, departed_to_destination, completed]
```

Добавить эту схему в `changes.items.oneOf` для dispatcher- и driver-истории.

## 11. Обязательные backend-тесты

### Обычная последовательность

1. Создать активную смену водителя и назначить заказ на её борт.
2. Получить `driverTrip.id` и исходный `version`.
3. Последовательно выполнить четыре команды `transition`.
4. Запросить историю заказа с ролями `driver`, `dispatcher`, `logist`, `admin`.
5. Проверить четыре `trip_stage_changed` в порядке времени, actor `driver` и
   точные пары из таблицы раздела 6.

### Сохранность общего статуса

Проверить, что между `departed_to_pickup`, `arrived_pickup` и
`departed_to_destination` сервер может возвращать одинаковый
`statusAtChange = in_progress`, но история всё равно содержит разные
`changes[field=tripStage]`.

### Идемпотентность и ошибки

- повторить один transition с тем же `Idempotency-Key` — есть ровно одно
  history-событие;
- повторить с устаревшим `expectedVersion` — конфликт и ноль новых событий;
- попытаться перейти через этап, назад или изменить чужой рейс — ошибка и ноль
  новых событий;
- выполнить 100 GET list/detail/history — число событий и версии не меняются.

### Пагинация и права

- `trip_stage_changed` корректно проходит через `limit`/`cursor` без пропусков
  и дубликатов;
- водитель другого рейса не читает событие;
- dispatcher, logist и admin видят одинаковые machine values и actor snapshot
  в рамках разрешённого заказа;
- в driver-проекции по-прежнему не появляются запрещённые финансовые поля.

## 12. Критерии готовности

- [ ] Каждое успешное подтверждение этапа водителем создаёт ровно одно
      `trip_stage_changed`.
- [ ] Событие содержит `field: "tripStage"`, непустые `before` и `after`,
      actor с ролью `driver` и корректное время.
- [ ] История показывает отдельные переходы, даже когда общий статус заказа
      остаётся `in_progress`.
- [ ] Повтор команды и простое чтение не создают дубликатов.
- [ ] OpenAPI, unit- и integration-тесты обновлены.
- [ ] Все четыре роли получают корректную role-safe историю.

## Связанные документы

- [Контракт команд водительских рейсов](./backend-driver-trip-command-contract.md)
- [Восстановление активного рейса после повторного входа](./backend-driver-trip-relogin-recovery.md)
- [История заказа: pagination и защита от неограниченного ответа](./backend-order-history-unbounded-response-and-pagination.md)
