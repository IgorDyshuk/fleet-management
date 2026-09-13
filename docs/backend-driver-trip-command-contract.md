# Backend-контракт водительских рейсов

Статус: точечное требование для подключения мобильного водителя
Дата: 12 августа 2026 года

## 1. Зачем нужен этот контракт

Мобильное приложение водителя не должно изменять заказ через общий endpoint
`/api/v1/orders/:orderId/transition`. Этот endpoint не содержит надёжной связи
с конкретным рейсом водителя и не позволяет безопасно проверить владельца
активной смены.

Все команды водителя должны выполняться через сущность `DriverTrip` и её
идентификатор `tripId`:

```text
/api/v1/driver/trips/:tripId/accept
/api/v1/driver/trips/:tripId/reject
/api/v1/driver/trips/:tripId/vehicle-problem
/api/v1/driver/trips/:tripId/transition
```

Мобильный клиент уже не подставляет `orderId` или `activeAssignment.id` вместо
`tripId`. Пока сервер не возвращает настоящий `driverTrip.id` и версию рейса,
команда должна быть заблокирована с понятной ошибкой, а не отправлена наугад.

## 2. Обязательное поле в водительской проекции

Для каждого заказа, который виден водителю и имеет активное назначение на его
текущий борт, `GET /api/v1/orders` и `GET /api/v1/orders/:id` должны возвращать:

```json
{
  "id": "order-uuid",
  "status": "assigned",
  "priority": "planned",
  "activeAssignment": {
    "id": "assignment-uuid",
    "vehicleId": "vehicle-uuid",
    "status": "scheduled"
  },
  "driverTrip": {
    "id": "driver-trip-uuid",
    "version": 9,
    "status": "assigned"
  }
}
```

Требования:

- `driverTrip.id` — отдельный UUID рейса, а не `order.id` и не
  `activeAssignment.id`;
- `driverTrip.version` — версия именно `DriverTrip`, а не версия заказа,
  назначения или смены;
- `driverTrip.status` — актуальное состояние DriverTrip. Оно должно
  соответствовать следующему допустимому переходу и имеет приоритет над
  отстающим `order.tripStage` в mobile-проекции;
- пара `id + version` должна быть актуальной на момент ответа;
- рейс должен принадлежать водителю из Bearer token и его активной смене;
- после снятия назначения, отказа, завершения или отмены рейс не должен
  оставаться активным в водительской проекции;
- до принятия срочного рейса сервер продолжает скрывать закрытые данные клиента.

Если активное назначение есть, а `driverTrip` отсутствует или неполный,
backend должен исправить проекцию. Мобильное приложение в этом случае только
показывает рейс и не отправляет команду с подставным идентификатором.

## 3. Команды и допустимые состояния

### 3.1. Срочный рейс ожидает ответа

Состояние:

```text
Order.status = assigned
Assignment.status = pending_driver
DriverTrip.status = pending_driver
```

Разрешены только:

```http
POST /api/v1/driver/trips/:tripId/accept
POST /api/v1/driver/trips/:tripId/reject
POST /api/v1/driver/trips/:tripId/vehicle-problem
```

`transition` в этом состоянии запрещён. Водитель не может нажать «Виїхав на
подачу», пока не принял срочный рейс.

Отказ принимает причину и, если требуется, комментарий:

```json
{
  "reason": "cannot_arrive_on_time",
  "comment": null,
  "expectedVersion": 9,
  "idempotencyKey": "driver-trip-reject-trip-uuid-v9"
}
```

После обычного отказа сервер одной транзакцией:

1. закрывает текущий `DriverTrip` и assignment;
2. переводит заказ в `waiting_logist`;
3. создаёт активную причину `driver_rejected`;
4. увеличивает версии рейса, назначения и заказа;
5. пишет audit/history и публикует `order.updated`/`order.status_changed`.

В созданной причине `driver_rejected` backend сохраняет в `details` идентификатор
и имя водителя конкретной попытки (`driverId`, `driverName`), snapshot борта
(`vehicleId`, `vehicleBoardNumber`, `vehicleModel`, `vehiclePlateNumber`), а также
переданные `driverRejectionReason` и `driverComment`. Эти поля нужны
management-клиентам, поскольку после возврата заказа активная смена и текущее
назначение уже могут быть закрыты.

### 3.1.1. Отмена ожидающего назначения логистом

Если логист отменяет pending-назначение, это не должно выглядеть для водителя
как его собственный отказ или истёкший таймаут. Сервер одной транзакцией:

1. закрывает `DriverTrip` и assignment со статусом `cancelled`;
2. переводит заказ в `waiting_logist`;
3. создаёт причину внимания `manual_attention` с
   `details.action = pending_assignment_cancelled`;
4. увеличивает версии заказа, assignment и рейса;
5. пишет audit/history с автором `logist`;
6. публикует событие обновления заказа и отдельный role-safe сигнал водителю.

Водитель должен получить информационное уведомление, например:

```json
{
  "id": "notification-uuid",
  "type": "assignment_cancelled_by_logist",
  "orderId": "order-uuid",
  "orderNumber": "PF-2026-000004",
  "vehicleId": "vehicle-uuid",
  "occurredAt": "2026-08-16T09:55:00Z"
}
```

Такой сигнал должен попасть в водительскую role-safe проекцию — через
WebSocket/push в production или через REST polling-проекцию на текущем этапе.
Одного удаления `activeAssignment` недостаточно: после удаления приложение не
может отличить отмену логистом от собственного отказа водителя или timeout.
Минимальный REST-вариант — возвращать непрочитанные
`assignment_cancelled_by_logist` в `GET /api/v1/orders` или отдельном
`GET /api/v1/driver/notifications`, с `notificationId` для клиентской
идемпотентной дедупликации.

На мобильном экране лист должен закрываться штатной slide-out-анимацией, после
чего показывается синее информационное сообщение «Призначення скасовано
логістом» с номером заказа. Это не ошибка и не должно отображаться красным
уведомлением. Локальный `reject` водителя и worker timeout используют другой
результат (`rejected`) и не должны порождать это сообщение.

### 3.2. Срочный рейс принят

После `accept`:

```text
Assignment.status = confirmed
DriverTrip.status = accepted
Order.status = assigned
Order.tripStage = null
```

С этого момента водитель **не может отказаться от срочного заказа** через
`reject`. Команда `reject` должна вернуть бизнес-ошибку и не менять ни одну
сущность. Повторный `accept` также запрещён.

Если возникла фактическая неисправность борта, используется только
`vehicle-problem`. Обычный `reject` после принятия для этого не подходит.

`vehicle-problem` должен быть одной серверной транзакцией. Она:

1. завершает активную смену и переводит борт в ремонт;
2. закрывает текущий рейс и возвращает его логисту с `resource_unavailable`;
3. находит **все незавершённые** назначения этого борта, включая уже начатый
   рейс (`Order.status IN (assigned, in_progress)`);
4. для каждого из них закрывает assignment (`superseded`, либо `cancelled` для
   ожидающего ответа водителя), очищает борт и смену, переводит заказ в
   `waiting_logist` и создаёт активную причину `resource_unavailable` с
   `details.breakdownReason`;
5. пишет историю и публикует изменение **для каждого** возвращённого заказа.

`completed`, `cancelled` и заказы другого борта не изменяются. Ремонт борта
никогда не восстанавливает освобождённое назначение или закрытый рейс;
`resource_unavailable` разрешается только новым назначением логиста, отменой
или завершением заказа. Нельзя реализовывать это серией клиентских запросов —
иначе логист увидит частично освобождённый борт.

Для принятого рейса доступна только следующая команда:

```http
POST /api/v1/driver/trips/:tripId/transition
```

### 3.3. Выполнение рейса

`transition` не является произвольным обновлением статуса. Водитель не может
передать `status`, `targetStatus` или этап, который не является следующим в
цепочке. Допустимы только последовательные переходы:

```text
accepted
  → departed_to_pickup
  → arrived_pickup
  → departed_to_destination
  → completed
```

Пример запроса:

```json
{
  "stage": "departed_to_pickup",
  "occurredAt": "2026-08-12T18:20:00Z",
  "expectedVersion": 10,
  "idempotencyKey": "driver-trip-transition-trip-uuid-v10-departed"
}
```

Для рейса в выполнении запрещены:

- переход назад на предыдущий этап;
- пропуск этапа;
- перевод в `rejected`, `cancelled` или `pending_driver`;
- прямое изменение `Order.status` через PATCH или общий order endpoint;
- отдельная команда «обновить статус» для заказа в `in_progress`: статус
  меняется только как результат разрешённого следующего перехода `DriverTrip`;
- отказ от уже принятого срочного заказа;
- изменение чужого рейса или рейса без активной смены;
- второй одновременно выполняемый рейс одного борта.

Разрешён только один следующий этап. После `completed` любые команды рейса
отклоняются.

## 4. Единые требования к безопасности команд

Каждый endpoint:

- принимает Bearer token и определяет `driverId` из сессии;
- проверяет, что `tripId` принадлежит этому водителю и его активной смене;
- требует `expectedVersion` именно `DriverTrip`;
- требует `idempotencyKey` для команд, изменяющих состояние;
- выполняется в одной транзакции вместе с audit/history;
- публикует outbox-событие только после успешного commit;
- возвращает актуальную проекцию заказа и рейса в ответе.

Минимальный успешный ответ:

```json
{
  "order": {
    "id": "order-uuid",
    "status": "assigned",
    "tripStage": "departed_to_pickup"
  },
  "driverTrip": {
    "id": "driver-trip-uuid",
    "version": 11,
    "status": "departed_to_pickup"
  }
}
```

Повтор той же команды с тем же ключом идемпотентности возвращает сохранённый
результат и не создаёт вторую историю или второе событие.

## 5. Ошибки, которые должен видеть клиент

Рекомендуемые стабильные коды:

| Ситуация | HTTP | Код |
|---|---:|---|
| `driverTrip.id` не принадлежит текущему водителю | 403 | `DRIVER_TRIP_FORBIDDEN` |
| Рейс не найден или уже закрыт | 404/409 | `DRIVER_TRIP_NOT_FOUND` / `DRIVER_TRIP_CLOSED` |
| Не совпала версия рейса | 409 | `VERSION_CONFLICT` |
| Нельзя отказаться после принятия | 409 | `URGENT_REJECT_NOT_ALLOWED` |
| Нельзя менять статус до принятия urgent | 409 | `URGENT_ACCEPT_REQUIRED` |
| Переход не следующий по цепочке | 422 | `INVALID_TRIP_TRANSITION` |
| Рейс уже завершён или отменён | 409 | `TRIP_TERMINAL` |
| Нет обязательного комментария для `other` | 422 | `DRIVER_REASON_COMMENT_REQUIRED` |

Ошибки должны быть верхнеуровневыми и пригодными для показа пользователю:

```json
{
  "code": "URGENT_REJECT_NOT_ALLOWED",
  "message": "Після прийняття термінового рейсу відмова недоступна.",
  "details": {
    "tripId": "driver-trip-uuid",
    "currentStatus": "accepted"
  }
}
```

## 6. Acceptance criteria

Backend считается готовым для подключения мобильного водителя, когда проходят
следующие проверки:

1. Водительский `GET /orders` возвращает настоящий `driverTrip.id` и его
   `version` для pending и accepted рейса.
2. Кнопка «Виїхав на подачу» вызывает только
   `/api/v1/driver/trips/:tripId/transition`.
3. Вызов общего `/api/v1/orders/:orderId/transition` для водителя отсутствует
   и сервер не использует его как альтернативу.
4. `transition` до `accept` срочного рейса отклоняется без изменения данных.
5. `reject` pending urgent возвращает заказ логисту с `driver_rejected`.
6. `reject` accepted/in-progress urgent отклоняется с
   `URGENT_REJECT_NOT_ALLOWED` без изменения заказа, рейса и смены.
7. Во время выполнения разрешён только один следующий этап; назад и через
   terminal-статусы перейти нельзя.
8. Повтор каждой команды с тем же `idempotencyKey` не дублирует историю,
   assignment или outbox-событие.
9. После отказа/завершения/снятия назначения водительский список больше не
   возвращает закрытый `driverTrip`.
10. Для каждой успешной команды другие роли получают новую единую проекцию
    заказа через REST/realtime.

Связанные документы:

- `docs/backend-logist-implementation.md`, разделы 7.10–7.11;
- `docs/backend-requirements.md`, разделы 10.5 и 10.10;
- `docs/backend-auth-driver-admin-first-stage.md`, разделы Driver trip и
  Trip transition;
- `docs/mobile-logist-workspace-architecture.md`, раздел о водительских
  endpoint’ах и `driverTrip`.
