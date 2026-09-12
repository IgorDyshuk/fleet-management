# Backend-контракт: события, Expo Push и обновление рабочих мест

**Статус:** готово к реализации backend.
**Назначение:** инженерное дополнение к
[server-event-push-delivery.md](server-event-push-delivery.md).
**Продуктовая матрица:** [system-push-notifications.md](system-push-notifications.md).
**Область:** Core MVP, одна организация, iOS/Android через Expo Push.

Этот документ фиксирует конкретный контракт доставки. Он не расширяет
утверждённый список уведомлений и не меняет бизнес-логику заказов, смен и
назначений.

## 1. Границы и обязательный принцип

- В этом контуре **не реализуется WebSocket**. Реактивный сигнал для мобильных
  устройств доставляется через Expo Push.
- REST API остаётся единственным источником истины. Push не содержит полную
  проекцию заказа и не является командой.
- Каждая бизнес-команда и server worker меняют состояние, версию, историю,
  audit и outbox в одной database transaction.
- Доставка Expo выполняется после commit. Её ошибка никогда не откатывает
  заказ, рейс, смену или борт.
- При входе, возврате из фона, нажатии на push и при неуспешной доставке mobile
  делает обычную REST-синхронизацию. Это гарантирует актуальность при потере
  push.

Если общий [backend-requirements.md](backend-requirements.md) описывает
WebSocket как один из вариантов Core MVP, для данного push-контура он заменён
этим документом: реализуются outbox, worker, Expo Push и REST-resync.

## 2. Термины и уровни событий

| Термин | Значение |
| --- | --- |
| Доменное событие | Факт изменения бизнес-состояния: `order.updated`, `shift.ended`, `vehicle.status_changed` и т. п. |
| Outbox event | Надёжно сохранённая запись доменного события, созданная в транзакции с изменением. |
| Получатель события | Пользователь, который должен обновить разрешённую ему проекцию или увидеть уведомление. |
| Delivery | Одна попытка доставить конкретный event на конкретное устройство. |
| Refresh-only | Push data-сигнал без пользовательского alert. Нужен для актуализации открытого приложения. |
| Notification | Data-сигнал плюс системный alert для события из утверждённой матрицы. |

Один инцидент может создавать несколько outbox events. Например, поломка борта
создаёт обновление каждого затронутого заказа и один агрегированный alert для
логиста/админа. Это корректно: обновления карточек и уведомление — разные
результаты одного инцидента.

## 3. Регистрация и жизненный цикл устройств

Используются endpoint из `backend-requirements.md`:

```http
POST   /api/v1/devices/register
PATCH  /api/v1/devices/:deviceId/push-token
POST   /api/v1/devices/:deviceId/heartbeat
DELETE /api/v1/devices/:deviceId
```

Все четыре требуют обычную авторизацию. Установка регистрируется сразу после
успешного входа и повторно при смене пользователя на устройстве.

### 3.1. Контракт endpoint

`POST /devices/register` создаёт или обновляет запись по `installationId`.

```json
{
  "installationId": "uuid-generated-and-persisted-by-mobile",
  "platform": "ios",
  "pushProvider": "expo",
  "pushToken": "ExponentPushToken[xxx]",
  "appVersion": "1.4.0",
  "buildNumber": "42"
}
```

Ответ:

```json
{
  "data": {
    "id": "device-uuid",
    "installationId": "installation-uuid",
    "isActive": true,
    "pushStatus": "registered"
  },
  "meta": { "requestId": "uuid" }
}
```

`PATCH /devices/:deviceId/push-token` принимает тот же набор полей, кроме
`installationId`, и используется, когда Expo выдал новый token. `heartbeat`
обновляет `lastSeenAt`, версию приложения и известный push status. Удаление
установки устанавливает `is_active = false`, очищает token и прекращает новые
delivery; физическое удаление истории не требуется.

### 3.2. Инварианты устройства

- `installation_id` уникален среди активных устройств. При входе другого
  пользователя на том же устройстве оно атомарно отвязывается от прежнего
  пользователя и закрепляется за новым.
- Один пользователь может иметь несколько активных устройств. Каждое получает
  свой delivery того же события.
- Активный `push_token` уникален в паре `push_provider + push_token`. При
  появлении token у другой установки прежняя активная связь деактивируется.
- Logout отзывает `auth_session`, но не удаляет device и token. Если у водителя
  сохранена активная смена, её привязанное устройство продолжает получать
  только обезличенные служебные уведомления. Нажатие всё равно требует login.
- При `DeviceNotRegistered` либо другом постоянном ответе Expo token
  деактивируется; следующий успешный register/patch может активировать его
  снова.
- Token, `installationId`, provider tickets и receipt errors считаются
  техническими данными: они не попадают в audit с открытым доступом и не
  пишутся целиком в обычные логи.

## 4. Хранилище outbox и delivery

Существующая таблица `outbox_events` из `backend-requirements.md` расширяется
следующими полями. Названия могут следовать конвенциям backend, но смысл и
уникальности обязательны.

### 4.1. `outbox_events`

| Поле | Требование |
| --- | --- |
| `id` | UUID, это стабильный `eventId` для mobile. |
| `event_type` | Публичный доменный тип (`order.created`, `order.updated`, `order.status_changed`, `shift.*`, `vehicle.status_changed`). |
| `aggregate_type`, `aggregate_id`, `aggregate_version` | Сущность и её версия после изменения. |
| `payload` | Технические ссылки на изменённые ресурсы и notification metadata; без приватных данных клиента. |
| `occurred_at`, `created_at` | UTC. |
| `dedup_key` | Уникальный ключ бизнес-события. |
| `available_at` | Время, когда worker может обработать событие. |
| `published_at` | Время успешной материализации recipient deliveries; не означает receipt от Expo. |
| `attempt_count`, `last_error` | Диагностика повторов outbox worker. |
| `locked_at`, `lock_owner` | Lease для безопасной параллельной обработки worker. |

`dedup_key` обязателен и строится в use case, например:

```text
order.updated:<orderId>:v<orderVersion>
driver_confirmation_timeout:<assignmentId>
planned_trip_reminder:<driverTripId>
pickup_soon:<orderId>:<scheduledAt>
vehicle_breakdown:<vehicleId>:<breakdownIncidentId>
```

Повтор команды с тем же `Idempotency-Key`, повтор job или retry не создаёт
второй outbox event с тем же `dedup_key`.

### 4.2. `event_recipients`

Получатели фиксируются **в той же транзакции**, что outbox event. Worker не
должен позднее угадывать, кто был водителем активной смены в момент события.

| Поле | Требование |
| --- | --- |
| `id`, `outbox_event_id`, `user_id` | UUID и связи. |
| `role_at_event` | `driver`, `logist`, `dispatcher` или `admin`. |
| `delivery_mode` | `refresh_only` или `notification`. |
| `notification_kind`, `priority` | Nullable для refresh-only; иначе канонический код из раздела 6. |
| `audience_key` | Уникален в паре с `outbox_event_id`; защищает от двойного recipient. |
| `created_at` | UTC. |

Пользователь, выполнивший команду, получает `refresh_only` только для других
его сессий, если это нужно для синхронизации. `notification` ему не создаётся.
Его устройство с исходной командой уже получает актуальную проекцию в REST
ответе.

### 4.3. `push_deliveries`

| Поле | Требование |
| --- | --- |
| `id`, `event_recipient_id`, `device_id` | UUID и связи. |
| `status` | `queued`, `sending`, `awaiting_receipt`, `delivered`, `retry_scheduled`, `permanent_failed`, `cancelled`. |
| `attempt_count`, `next_attempt_at`, `locked_at`, `lock_owner` | Retry и lease. |
| `expo_ticket_id`, `expo_receipt_id` | Nullable технические идентификаторы provider. |
| `last_error_code`, `last_error_at` | Диагностика без token и приватных данных. |
| `sent_at`, `receipt_checked_at`, `created_at`, `updated_at` | UTC. |

Ограничения:

```text
UNIQUE (event_recipient_id, device_id)
UNIQUE (outbox_event_id, audience_key)
```

Outbox считается опубликованным, когда из всех зафиксированных recipients
созданы delivery либо у получателя нет активного устройства. Последнее не
является ошибкой: при следующем login REST загрузит актуальное состояние.

## 5. Кому отправлять событие

В Core MVP одна организация; scope роли означает все активные аккаунты этой
роли в организации. Уведомление получает каждое активное устройство каждого
подходящего пользователя.

| Получатель | Точное правило |
| --- | --- |
| Водитель | Только пользователь активной смены борта, назначенного на заказ, либо привязанное устройство сохранённой активной смены. |
| Логист | Все активные пользователи с ролью `logist`. |
| Диспетчер | Все активные пользователи с ролью `dispatcher`, кроме автора собственной команды для alert. |
| Администратор | Все активные пользователи с ролью `admin`; alert только о поломке борта. |
| Автор события | Не получает alert о собственной успешной команде. Другие его устройства могут получить только refresh-only. |

Если пользователь деактивирован, его `event_recipients` не создаются. Если
устройство деактивировалось после фиксации получателя, delivery отменяется без
retry. Добавленный после события пользователь не получает старый push, но видит
состояние после обычного REST bootstrap.

## 6. Канонический payload и notification kinds

Каждый Expo message несёт только технический `data`. Для `notification` server
добавляет короткий, локализованный alert без данных клиента; для
`refresh_only` не добавляет alert. Текст не является источником истины.

```json
{
  "eventId": "uuid",
  "schemaVersion": 1,
  "type": "order.status_changed",
  "occurredAt": "2026-08-21T09:40:00Z",
  "resources": [
    { "type": "order", "id": "order-uuid", "version": 9 },
    { "type": "vehicle", "id": "vehicle-uuid", "version": 17 }
  ],
  "notification": {
    "kind": "driver_confirmation_timeout",
    "priority": "critical",
    "groupKey": null
  }
}
```

- `resources` содержит только `order`, `vehicle`, `shift` или `driver_trip` и
  их UUID/version. Объекты, недоступные роли получателя, в его payload не
  указываются.
- `notification` отсутствует у `refresh_only`.
- `eventId` одинаков для delivery одного outbox event и дедуплицируется mobile.
- `groupKey` нужен только для агрегированного alert. Он не заменяет `eventId`.
- Нельзя передавать адрес, контакт, комментарий, финансовые поля, имя клиента
  либо полную проекцию order. Публичный номер допустим только в системном alert
  и не обязателен в `data`.

Поддерживаемые `notification.kind`:

| Код | Получатель | Когда создаётся |
| --- | --- | --- |
| `urgent_order_created` | logist | Диспетчер создал срочный заказ. |
| `planned_order_created` | logist | Диспетчер создал плановый заказ. |
| `urgent_assignment_offered` | driver | Срочное назначение на борт активной смены. |
| `planned_assignment_created` | driver | Плановое назначение на борт активной смены. |
| `order_conditions_changed` | driver, logist | Критично изменены условия соответствующего рейса/назначенного заказа. |
| `order_cancelled` | driver, dispatcher | Заказ отменён. |
| `urgent_assignment_accepted` | logist, dispatcher | Водитель принял срочный рейс. |
| `driver_rejected` | logist, dispatcher | Водитель отказался. |
| `driver_confirmation_timeout` | logist, dispatcher | Server worker закрыл истёкшее ожидание. |
| `resource_unavailable` | logist, dispatcher | Борт, смена или водитель сделали заказ недоступным. |
| `vehicle_breakdown_affected_orders` | logist, dispatcher, admin | Один агрегированный incident поломки с полным количеством затронутых заказов. Логист и админ получают его и при `0`; диспетчер — только при количестве больше `0`. |
| `pickup_soon` | logist, dispatcher | Скоро подача, но активного назначения нет. |
| `pickup_overdue` | logist, dispatcher | Время подачи наступило, активного назначения нет. |
| `planned_trip_reminder` | driver | За один час до любого назначенного рейса: планового или принятого срочного. Имя kind сохраняется для обратной совместимости. |
| `vehicle_or_shift_unavailable` | driver | Борт в ремонте либо смена принудительно завершена. |
| `trip_completed` | dispatcher | Рейс завершён. |

Для `order_cancelled`, адресованного водителю, сервер обязан зафиксировать
получателя до закрытия assignment/DriverTrip, включить ресурсы `order` и
`driver_trip` и отправить alert: title `Замовлення скасовано`, body
`Замовлення {publicNumber} скасовано логістом.` Событие создаётся при отмене
назначенного заказа на любом нетерминальном этапе и не создаётся для водителя,
если заказ ещё не был назначен.

`assignment_conflict` не является самостоятельным `notification.kind` для
пользовательского alert. Сервер сохраняет эту причину в заказах и отправляет
refresh-only data event с `notification = null`. Если конфликт возник из-за
критичного редактирования диспетчером, единственный alert имеет kind
`order_conditions_changed`, содержит ресурсы обоих заказов и текст с обоими
публичными номерами.

## 7. Правила materialization и Expo delivery

1. Outbox worker получает пачку доступных, не опубликованных events через
   row locking/lease (`FOR UPDATE SKIP LOCKED` или эквивалент).
2. Из зафиксированных `event_recipients` создаются `push_deliveries` для
   активных устройств. Уникальные ограничения делают шаг идемпотентным.
3. Delivery worker берёт только `queued`/`retry_scheduled` записи с истёкшим
   `next_attempt_at`, формирует Expo messages и отправляет их пачками в рамках
   лимитов provider.
4. Успешный Expo ticket переводит delivery в `awaiting_receipt`; worker receipt
   получает итог и переводит его в `delivered` или планирует retry.
5. Временная ошибка сети/provider получает ограниченный exponential backoff с
   jitter. После исчерпания лимита попыток запись становится `permanent_failed`
   и создаёт alert/metric для команды, но не повторяет бизнес-событие.
6. Постоянная ошибка невалидного token деактивирует token и delivery становится
   `cancelled` либо `permanent_failed` с кодом причины.

Provider delivery имеет семантику **at least once**. Корректность обеспечивают
`eventId`, уникальность delivery и идемпотентная обработка mobile, а не надежда
на exactly-once от Expo.

Для событий по одному заказу можно передавать внутренний `collapseKey`
`order:<orderId>` в provider adapter, если это поддерживается платформой. Он
снижает шум, но не участвует в дедупликации и не может отменять критичное
уведомление (`urgent_assignment_offered`, timeout, поломка).

## 8. Server workers и точные правила времени

Все сравнения происходят по UTC, а сроки берутся из сохранённых полей заказа и
рейса. Worker запускается непрерывно либо с периодом не более 5 секунд;
несколько экземпляров допустимы только с claim/lease и транзакционной
идемпотентностью.

| Worker | Условие | Результат и уникальность |
| --- | --- | --- |
| `driver-confirmation-timeout` | `Assignment.status = pending_driver`, `DriverTrip.status = pending_driver`, `confirmation_expires_at <= now` | Одной транзакцией закрывает assignment/trip, возвращает order в `waiting_logist`, создаёт `driver_confirmation_timeout`, history/audit и outbox. `dedup_key = driver_confirmation_timeout:<assignmentId>`. |
| `planned-trip-reminder` | `DriverTrip.status = assigned`, рейс не начат, не отменён и не завершён, `scheduled_at - 1h <= now` и reminder ещё не отправлен. Проверка не зависит от `Order.priority`: учитываются плановый и принятый срочный рейс | Создаёт только outbox driver alert. `dedup_key = planned_trip_reminder:<driverTripId>`. |
| `pickup-attention` | Заказ не terminal; наступило окно двух часов до `scheduled_at`, затем само время подачи | Обновляет attention reason `pickup_soon`/`pickup_overdue` по существующему контракту. Alert логисту и диспетчеру создаётся только при отсутствии активного назначения. `dedup_key` включает `orderId` и `scheduledAt`. |
| `outbox-publication` | `published_at IS NULL AND available_at <= now` | Материализует deliveries без повторного recipient/device. |
| `push-delivery` | Delivery готов к отправке либо retry | Отправляет Expo и сохраняет ticket/status. |
| `push-receipt` | Есть `awaiting_receipt` | Сохраняет receipt, retry либо деактивирует token. |

Timeout проверяет состояние под блокировкой непосредственно перед изменением.
Принятие водителем, отказ, отмена pending-назначения или переназначение,
зафиксированные раньше timeout, делают timeout no-op. Ни timeout, ни reminder не
полагаются на открытое приложение.

Для обычного доступного provider целевое время от commit бизнес-транзакции до
принятия Expo delivery — не более 5 секунд в 95% случаев. Таймаут начинается
не позднее 5 секунд после `confirmation_expires_at`. Показ на устройстве не
имеет жёсткой гарантии из-за ограничений ОС и Expo, поэтому REST-resync остаётся
обязательным.

## 9. Особые бизнес-сценарии

### 9.1. Поломка борта

Use case поломки выполняет требования
[backend-vehicle-breakdown-future-orders-contract.md](backend-vehicle-breakdown-future-orders-contract.md).
Он создаёт:

1. `order.updated`/`order.status_changed` refresh events для каждого
   затронутого заказа и его разрешённых ролей;
2. одно агрегированное notification event с `groupKey = breakdown:<incidentId>`:
   - всем логистам и администраторам — при любом количестве, включая `0`;
   - всем диспетчерам — только если затронут хотя бы один заказ;
   - событие содержит один `vehicle` resource и полный набор затронутых
     `order` resources, чтобы клиент получил окончательное количество;
3. `resource_unavailable` по каждому заказу публикуется как `refresh_only` для
   обновления карточек логиста и диспетчера, но не как отдельный alert;
4. refresh/notification водителю в соответствии с его доступной проекцией.

Нельзя отправлять N alert по заказам ни логисту, ни диспетчеру, ни
администратору. Один `incidentId` поломки создаёт ровно один alert на каждого
получателя соответствующей роли.

### 9.2. Критичное редактирование диспетчером

При изменении срочности, времени, маршрута, типа операции, веса или комментария
назначенного заказа backend в той же транзакции обновляет версию order, пишет
history/audit и создаёт `order.updated` с `order_conditions_changed` для
актуального водителя и логистов. Независимо от alert все получатели с доступом
получают refresh event, поэтому карточка логиста возвращается в очередь с
`order_changed` сразу, а не после ручного refresh.

Если это изменение одновременно создаёт `assignment_conflict`, backend не
создаёт второй alert. Единственный `order_conditions_changed` alert для
логиста сообщает номер изменённого и конфликтующего заказа; самостоятельное
событие конфликта остаётся refresh-only.

### 9.3. Собственные действия и другие сессии

Автор команды не получает системный alert. Его REST-response обязан вернуть
полную обновлённую role-safe проекцию. Остальные аккаунты и, при необходимости,
другие устройства автора получают refresh-only без второго уведомления.

## 10. REST-resync после data event

Mobile дедуплицирует `eventId`, затем загружает свежие данные. Backend не обязан
создавать новый endpoint специально для push, но обязан гарантировать, что его
существующие role-safe read endpoints уже отдают результат committed
транзакции:

| Ресурс из payload | Требуемое действие mobile |
| --- | --- |
| `order` | Загрузить доступную текущей роли проекцию конкретного заказа; при `404`/`403` обновить список рабочего места. |
| `driver_trip` | Загрузить актуальный список/детали водительских рейсов вместе с `driverTrip.id` и `driverTrip.version`. |
| `vehicle`, `shift` | Загрузить доступную role-safe проекцию ресурса и связанные списки. |
| Нет доступной детали или агрегированный incident | Загрузить соответствующие рабочие списки. |

Ответы должны содержать версии изменённых сущностей. Клиент применяет только
данные не старее локальной версии. Если event пришёл до репликации read-model,
API может вернуть retryable `409/503` с `Retry-After`; mobile повторяет resync
и не показывает устаревший alert как окончательный результат.

## 11. Наблюдаемость

Нужны метрики и защищённые логи без персональных данных:

- число outbox events по типу и возрасту oldest unpublished event;
- число delivery по status, provider error code, числу попыток и платформе;
- latency `transaction commit → delivery sent` и `sent → receipt`;
- число деактивированных token;
- количество timeout/reminder/attention jobs и их задержка от deadline;
- предупреждение о delivery, застрявших дольше 10 минут, и outbox event,
  не опубликованном дольше 1 минуты.

Операционный runbook должен позволять безопасно повторить delivery конкретного
`eventId` без создания нового business event и без повторной смены состояния.

## 12. Обязательные backend integration-тесты

1. Каждая строка матрицы из `system-push-notifications.md` создаёт правильные
   refresh/notification recipients, `notification.kind` и role-safe payload.
2. Успешная бизнес-транзакция содержит состояние, history/audit, outbox и
   recipients; ошибка до commit не оставляет ни одного из них.
3. Повтор команды с тем же idempotency key, worker retry и два параллельных
   worker не создают второй outbox event, recipient или delivery.
4. Пользователь с несколькими устройствами получает один delivery на каждое;
   автор не получает alert о собственной команде; деактивированный пользователь
   и device не получают delivery.
5. Смена пользователя на одном `installationId` отзывает старую привязку;
   старый пользователь больше не получает push на это устройство.
6. Expo transient error приводит к retry без дублирования business event;
   `DeviceNotRegistered` деактивирует token; receipt success завершает delivery.
7. Timeout срабатывает без запущенного mobile, ровно один раз и проигрывает
   принятому/отклонённому/отменённому до дедлайна назначению.
8. Reminder за час и `pickup_soon`/`pickup_overdue` создаются один раз,
   не создаются для отменённого/завершённого рейса и используют UTC-границы.
9. Поломка N заказов создаёт N refresh events и ровно один агрегированный alert
   логисту/админу с корректным количеством; заказы другого борта не затронуты.
10. Критичное изменение назначенного заказа сразу создаёт refresh для логиста
    и не требует polling или ручного обновления.
11. Payload каждого вида не содержит адрес, контакт клиента, комментарий,
    финансовые данные и данные недоступных роли ресурсов.
12. После получения event role-safe REST endpoint возвращает committed версию;
    mobile может восстановить состояние, даже если Expo delivery не удалась.

## 13. Критерий передачи в mobile

Backend считается готовым к подключению mobile, когда в staging доступны:

- device registration/token lifecycle;
- role-safe Expo data payload версии 1;
- worker timeout, reminder и attention;
- outbox/delivery/receipt с идемпотентностью;
- все события из утверждённой матрицы и тесты выше;
- OpenAPI для device endpoint и всех REST read-проекций, используемых при
  resync;
- тестовый Expo project/configuration и способ проверить foreground,
  background и logout с сохранённой сменой.

Только после этого mobile подключает системные push. Внутриприложенные
уведомления остаются тем же пользовательским сценарием: они используют
полученный event как сигнал и показываются только после role-safe REST-resync.
