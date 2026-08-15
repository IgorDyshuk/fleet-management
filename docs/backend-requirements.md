# Project Fleet: техническое задание на backend

**Версия:** 1.3<br>
**Дата:** 10 августа 2026 года<br>
**Получатель:** backend-разработчик<br>
**Статус:** основа для согласования API и реализации

## 1. Цель документа

Backend должен быть единым источником истины для:

- веб-кабинета диспетчера;
- мобильного приложения логиста;
- мобильного приложения водителя на iOS и Android.

Сервер хранит пользователей, автомобили, смены, заказы, назначения, статусы, устройства и аудит. Он проверяет все бизнес-правила независимо от интерфейса. Frontend не должен иметь возможность обойти ограничения прямым запросом.

Главный бизнес-принцип: **заказ назначается на автомобиль, а водитель получает его потому, что находится на активной смене этого автомобиля**.

## 2. Обязательная последовательность реализации

Backend разрабатывается в два этапа.

### 2.1. Этап 1 — Core MVP без карт

Первостепенно требуется полностью реализовать бизнес-логику без карт, GPS, геокодирования и расчёта расстояний.

В Core MVP входят:

- авторизация;
- роли и права;
- пользователи;
- справочники операций;
- автомобили;
- смены водитель—автомобиль;
- заказы;
- назначения на автомобили;
- проверка временных конфликтов;
- срочные и плановые заказы;
- принятие и отказ водителя;
- последовательные статусы рейса;
- будущий план борта;
- поломка;
- санитарная обработка;
- аварийное переназначение;
- WebSocket-события;
- регистрация устройств;
- push-уведомления;
- аудит;
- idempotency и защита от дублей;
- тестовое и production-окружение.

Логист на этом этапе выбирает автомобиль по статусу, текущему водителю, расписанию и отсутствию конфликтов. Расстояние до заказа не рассчитывается.

### 2.2. Этап 2 — Geo-модуль

После приёмки Core MVP добавляются:

- приём GPS-координат;
- последняя позиция автомобиля;
- история координат;
- актуальность GPS;
- карта логиста;
- геокодирование адресов;
- расстояние и ETA;
- рейтинг ближайших автомобилей;
- события устаревшего GPS.

Core MVP не должен зависеть от картографического провайдера. При этом модели смен, устройств, автомобилей и адресов проектируются так, чтобы Geo-модуль подключился без переписывания ядра.

## 3. Границы ответственности backend

Backend отвечает за:

- хранение состояния;
- проверку ролей;
- проверку переходов статусов;
- предотвращение двойных назначений;
- предотвращение пересечения рейсов;
- связь водителя и борта через смену;
- определение получателя задания;
- создание событий для WebSocket и push;
- атомарное выполнение критичных операций;
- историю и аудит;
- восстановление состояния после переподключения клиентов.

Backend не отвечает за:

- отрисовку интерфейса;
- системные GPS-разрешения iOS/Android;
- установку APK/TestFlight;
- открытие внешнего навигатора;
- хранение секретов внутри мобильного клиента.

## 4. Рекомендуемая логическая архитектура

Конкретный язык и фреймворк выбирает backend-разработчик. Требования к поведению не зависят от стека.

Минимальные компоненты:

```mermaid
flowchart LR
    WEB["Web диспетчера"] --> API["REST API"]
    MOBILE["Mobile логиста/водителя"] --> API
    WEB <--> WS["WebSocket Gateway"]
    MOBILE <--> WS
    API --> DB[("Реляционная БД")]
    API --> OUTBOX[("Outbox / очередь событий")]
    WORKER["Background Worker"] --> OUTBOX
    WORKER --> PUSH["Expo Push → APNs/FCM"]
    WS --> OUTBOX
```

Для Core MVP необходимы:

- REST API;
- реляционная база с транзакциями и ограничениями;
- WebSocket или совместимый realtime-канал;
- background worker;
- механизм transactional outbox либо эквивалентная гарантия, что событие не потеряется после успешной транзакции;
- OpenAPI-описание.

Redis, отдельный брокер сообщений и другие инфраструктурные компоненты допускаются, но не являются самоцелью. Архитектура должна соответствовать фактической нагрузке небольшого автопарка.

Core MVP обслуживает одну организацию. Полноценная multi-tenant архитектура, биллинг организаций и разделение нескольких заказчиков не входят в текущий объём. При этом системные таблицы не должны использовать захардкоженные данные конкретного сотрудника или автомобиля.

## 5. Общие правила API

### 5.1. Базовый формат

- протокол: HTTPS;
- формат: JSON UTF-8;
- версия: `/api/v1`;
- серверное время: UTC;
- формат времени: ISO 8601;
- часовой пояс отображения: `Europe/Kyiv`;
- внутренние ID: UUID;
- телефон: нормализованный формат E.164;
- публичный номер заказа: отдельное человекочитаемое поле.

Пример публичного номера:

```text
PF-2026-000140
```

Публичный номер не используется как первичный ключ.

### 5.2. Заголовки

```http
Authorization: Bearer <access-token>
X-Request-ID: <uuid>
Idempotency-Key: <uuid>
```

`Idempotency-Key` обязателен для:

- создания заказа;
- начала смены;
- назначения;
- принятия/отказа;
- изменения статуса;
- поломки;
- завершения смены;
- атомарного завершения смены с выходом из аккаунта.

### 5.3. Успешный ответ

```json
{
  "data": {},
  "meta": {
    "requestId": "uuid"
  }
}
```

### 5.4. Ошибка

```json
{
  "error": {
    "code": "ORDER_STATUS_CONFLICT",
    "message": "Заказ уже изменён другим пользователем",
    "details": {
      "currentStatus": "assigned",
      "expectedStatus": "queue"
    },
    "requestId": "uuid"
  }
}
```

Основные HTTP-коды:

- `400` — неверный формат;
- `401` — не авторизован;
- `403` — недостаточно прав;
- `404` — объект не найден;
- `409` — конфликт состояния или версии;
- `422` — бизнес-валидация;
- `429` — превышение лимита;
- `500` — внутренняя ошибка;
- `503` — временно недоступная зависимость.

### 5.5. Конкурентное изменение

Основные сущности имеют числовое поле `version`. Команда изменения передаёт `expectedVersion`. Если версия уже изменилась, сервер отвечает `409 VERSION_CONFLICT` и возвращает актуальную версию.

### 5.6. Списки

Для больших списков используется cursor pagination:

```json
{
  "data": [],
  "meta": {
    "nextCursor": "opaque-cursor",
    "hasMore": true
  }
}
```

## 6. Роли и матрица доступа

Роли:

- `dispatcher`;
- `logist`;
- `driver`;
- `admin`.

| Действие | Dispatcher | Logist | Driver | Admin |
| --- | --- | --- | --- | --- |
| Создать заказ | да | опционально | нет | да |
| Изменить данные заказа до рейса | да | да | нет | да |
| Смотреть очередь | ограниченно | да | нет | да |
| Назначить/переназначить борт | нет | да | нет | пока нет |
| Начать свою смену | нет | нет | да | да |
| Завершить свою смену | нет | нет | да | да |
| Принудительно завершить смену | нет | да | нет | да |
| Принять срочный заказ | нет | нет | только свой борт | да |
| Изменить статус рейса | нет | корректировка | только свой борт | да |
| Сообщить о поломке | нет | да | свой борт | да |
| Управлять автомобилями | нет | ограниченно | нет | да |
| Управлять пользователями | нет | нет | нет | да |
| Смотреть аудит | нет | ограниченно | нет | да |
| Смотреть GPS | нет | этап 2 | нет | этап 2 |

Backend проверяет роль и принадлежность объекта. Одной проверки роли недостаточно: водитель может менять только заказ автомобиля своей активной смены.

Публичной регистрации пользователей нет. Аккаунты создаёт администратор, указывая
имя, роль и минимум один идентификатор входа: телефон или email. Сервер генерирует
временный пароль, а при первом входе пользователь обязан заменить его на постоянный.
Детальный контракт зафиксирован в
[`docs/user-provisioning-and-first-login.md`](./user-provisioning-and-first-login.md).

## 7. Модель данных Core MVP

Названия таблиц являются рекомендуемыми. Допускается эквивалентная структура с теми же ограничениями.

### 7.1. `users`

| Поле | Тип/смысл |
| --- | --- |
| `id` | UUID |
| `role` | dispatcher/logist/driver/admin |
| `full_name` | ФИО |
| `phone` | уникальный E.164, nullable |
| `email` | уникальный, nullable |
| `password_hash` | безопасный hash |
| `must_change_password` | обязательна ли смена временного пароля |
| `temporary_password_issued_at` | время выдачи временного пароля, nullable |
| `temporary_password_expires_at` | окончание срока временного пароля, nullable |
| `password_changed_at` | время последней установки постоянного пароля, nullable |
| `password_version` | версия credential для отзыва старых tokens |
| `failed_login_attempts` | счётчик неудачных попыток |
| `locked_until` | временная блокировка входа, nullable |
| `is_active` | доступ разрешён/запрещён |
| `last_vehicle_id` | последний борт водителя, nullable |
| `created_by` | администратор, создавший аккаунт |
| `created_at` | UTC |
| `updated_at` | UTC |
| `version` | optimistic locking |

Нельзя физически удалять пользователя, участвовавшего в рейсах. Используется деактивация.
Минимум одно из полей `phone`/`email` обязательно. Оба поля нормализуются и имеют
отдельные уникальные индексы, включая деактивированные аккаунты.

### 7.2. `devices`

| Поле | Тип/смысл |
| --- | --- |
| `id` | UUID, генерируется приложением или сервером |
| `user_id` | владелец текущей регистрации |
| `platform` | ios/android/web |
| `installation_id` | уникальная установка приложения |
| `push_token` | Expo push token или native token |
| `push_provider` | expo/apns/fcm |
| `app_version` | версия приложения |
| `build_number` | номер сборки |
| `is_active` | можно ли отправлять push |
| `last_seen_at` | последняя активность |
| `created_at` | UTC |
| `updated_at` | UTC |

Один пользователь может иметь несколько устройств. Один `installation_id` не должен одновременно принадлежать разным активным пользователям.

### 7.2.1. `auth_sessions`

Серверная сессия нужна, чтобы logout действительно отзывал доступ, а не только удалял токены на телефоне.

| Поле | Тип/смысл |
| --- | --- |
| `id` | UUID; значение используется как `sid` в access token |
| `user_id` | владелец сессии |
| `device_id` | устройство, с которого выполнен вход |
| `refresh_token_hash` | hash текущего refresh token; исходный token не хранится |
| `token_family_id` | семья refresh token для rotation и обнаружения повторного использования |
| `status` | active/revoked/expired |
| `last_used_at` | UTC |
| `expires_at` | UTC |
| `revoked_at` | nullable |
| `revoke_reason` | logout/logout_all/user_deactivated/security, nullable |
| `created_at` | UTC |

Logout отзывает конкретную `auth_session`. `logout-all` отзывает все активные сессии пользователя. Отзыв auth-сессии не удаляет `device`, push token или историю смен.

### 7.3. `vehicles`

| Поле | Тип/смысл |
| --- | --- |
| `id` | UUID |
| `board_number` | человекочитаемый номер борта, уникальный |
| `model` | модель |
| `plate_number` | номерной знак, уникальный |
| `operational_status` | ready/sanitation/repair/inactive |
| `supports_standard` | boolean |
| `supports_xl` | boolean |
| `notes` | служебный комментарий |
| `created_at` | UTC |
| `updated_at` | UTC |
| `version` | optimistic locking |

`free`, `busy` и `offline` не должны храниться как независимый основной статус. Они вычисляются из `operational_status`, активной смены и заказов.

### 7.4. `operation_types`

| Поле | Тип/смысл |
| --- | --- |
| `id` | UUID или стабильный код |
| `code` | уникальный код |
| `name` | название |
| `default_duration_minutes` | норматив |
| `is_active` | доступен для новых заказов |
| `created_at` | UTC |
| `updated_at` | UTC |

Начальные значения:

- `morgue_pickup` — забор в морг;
- `home_carryout` — вынос из дома;
- `cemetery_procession` — процессия на кладбище;
- `cremation_transit` — транзит на кремацию.

### 7.5. `orders`

| Поле | Тип/смысл |
| --- | --- |
| `id` | UUID |
| `public_number` | PF-..., уникальный |
| `priority` | urgent/planned |
| `operation_type_id` | справочник операций |
| `body_size` | standard/xl |
| `scheduled_start_at` | плановое начало, UTC |
| `scheduled_end_at` | плановый конец, UTC |
| `pickup_address_text` | адрес подачи |
| `pickup_latitude` | nullable, резерв для этапа 2 |
| `pickup_longitude` | nullable, резерв для этапа 2 |
| `dropoff_address_text` | адрес доставки |
| `dropoff_latitude` | nullable, резерв для этапа 2 |
| `dropoff_longitude` | nullable, резерв для этапа 2 |
| `client_name` | имя заказчика |
| `client_phone` | телефон |
| `dispatcher_comment` | комментарий |
| `status` | жизненный цикл заказа |
| `active_assignment_id` | текущее назначение, nullable |
| `reassignment_reason` | причина возврата, nullable |
| `created_by` | диспетчер/администратор |
| `created_at` | UTC |
| `updated_at` | UTC |
| `completed_at` | nullable |
| `cancelled_at` | nullable |
| `version` | optimistic locking |

Координаты адресов в Core MVP остаются `null`. Никакой вызов картографического API не выполняется.

### 7.6. `order_assignments`

История всех назначений. Перезаписывать старое назначение нельзя.

| Поле | Тип/смысл |
| --- | --- |
| `id` | UUID |
| `order_id` | заказ |
| `vehicle_id` | назначенный борт |
| `driver_id_snapshot` | водитель активной смены на момент назначения |
| `shift_id_snapshot` | смена на момент назначения |
| `status` | pending_driver/accepted/rejected/superseded/completed/cancelled |
| `scheduled_start_at` | начало слота |
| `scheduled_end_at` | конец слота |
| `assigned_by` | логист/admin |
| `assigned_at` | UTC |
| `driver_decision_at` | nullable |
| `decision_reason` | nullable |
| `superseded_at` | nullable |
| `version` | optimistic locking |

У заказа не более одного активного назначения. Старое становится `rejected`, `superseded`, `completed` или `cancelled`.

### 7.7. `shifts`

| Поле | Тип/смысл |
| --- | --- |
| `id` | UUID |
| `driver_id` | водитель |
| `vehicle_id` | борт |
| `device_id` | телефон, с которого начата смена |
| `status` | active/completed/force_ended/breakdown |
| `started_at` | UTC |
| `ended_at` | nullable |
| `ended_by` | nullable |
| `end_reason` | nullable |
| `takeover_of_shift_id` | nullable |
| `created_at` | UTC |
| `version` | optimistic locking |

Ограничения базы:

- у одного водителя не более одной активной смены;
- у одного автомобиля не более одной активной смены;
- устройство активной смены должно принадлежать водителю;
- автомобиль `repair`, `sanitation` или `inactive` нельзя принять без отдельной разрешённой операции.

### 7.8. `order_status_history`

| Поле | Тип/смысл |
| --- | --- |
| `id` | UUID |
| `order_id` | заказ |
| `from_status` | предыдущий статус |
| `to_status` | новый статус |
| `actor_user_id` | исполнитель |
| `actor_role` | роль на момент действия |
| `shift_id` | nullable |
| `reason` | nullable |
| `occurred_at` | бизнес-время события |
| `created_at` | серверное время записи |

### 7.9. `audit_events`

Хранит административные и критичные действия:

- создание/изменение/отмена заказа;
- назначение и переназначение;
- начало/завершение/перехват смены;
- принудительная корректировка статуса;
- поломка и восстановление;
- изменения пользователя;
- изменение справочников.

Аудит не должен редактироваться через обычный API.

### 7.10. `outbox_events`

Событие создаётся в той же транзакции, что и бизнес-изменение. Worker доставляет его в WebSocket и push.

Поля:

- `id`;
- `event_type`;
- `aggregate_type`;
- `aggregate_id`;
- `aggregate_version`;
- `payload`;
- `created_at`;
- `published_at`;
- `attempt_count`;
- `last_error`.

### 7.11. `idempotency_records`

Хранит ключ, пользователя, endpoint, hash запроса и сохранённый ответ. Повтор того же запроса возвращает исходный результат. Повтор ключа с другим body отвечает `409 IDEMPOTENCY_KEY_REUSED`.

## 8. Статусы и бизнес-переходы

### 8.1. Заказ

Статусы:

- `draft` — необязательный серверный черновик;
- `queue` — ждёт решения логиста;
- `reassignment` — аварийно возвращён в очередь;
- `pending_driver` — срочный рейс ждёт решения водителя;
- `assigned` — назначен и подтверждён либо является плановым;
- `departed_to_pickup` — водитель выехал к адресу подачи;
- `arrived_pickup` — водитель прибыл к адресу подачи;
- `departed_to_destination` — водитель выехал к месту назначения;
- `completed` — завершён;
- `cancelled` — отменён.

Разрешённые переходы:

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> Queue
    Queue --> PendingDriver: срочное назначение
    Queue --> Assigned: плановое назначение
    Reassignment --> PendingDriver: срочное переназначение
    Reassignment --> Assigned: плановое переназначение
    PendingDriver --> Assigned: водитель принял
    PendingDriver --> Queue: водитель отказался
    Assigned --> DepartedToPickup
    DepartedToPickup --> ArrivedPickup
    ArrivedPickup --> DepartedToDestination
    DepartedToDestination --> Completed
    Assigned --> Reassignment: поломка/переназначение
    DepartedToPickup --> Reassignment: поломка
    ArrivedPickup --> Reassignment: поломка
    DepartedToDestination --> Reassignment: поломка
    Queue --> Cancelled
    Reassignment --> Cancelled
    PendingDriver --> Cancelled
    Assigned --> Cancelled
    Draft --> Cancelled
```

`completed` и `cancelled` являются терминальными. Их возврат возможен только отдельной административной процедурой, если заказчик её утвердит позднее.

### 8.2. Assignment

- `pending_driver`;
- `accepted`;
- `rejected`;
- `superseded`;
- `completed`;
- `cancelled`.

Плановое назначение сразу получает `accepted` и не требует отдельной кнопки подтверждения водителя. По текущему правилу любое назначение требует активной смены на борту. Срочное назначение дополнительно получает `pending_driver` и ждёт явного решения водителя.

### 8.3. Операционное состояние автомобиля

Хранимое:

- `ready`;
- `sanitation`;
- `repair`;
- `inactive`.

Вычисляемое для API:

- `offline` — нет активной смены;
- `free` — есть смена, нет активного/ближайшего задания;
- `conditionally_free` — сейчас свободен, но имеет будущий рейс;
- `awaiting_driver` — срочный рейс ждёт решения;
- `awaiting_departure` — назначен, но выезд не начат;
- `busy` — `departed_to_pickup`, `arrived_pickup` или `departed_to_destination`;
- `sanitation`;
- `repair`;
- `inactive`.

Frontend не должен самостоятельно собирать этот статус из разных запросов. Backend возвращает рассчитанный `displayStatus` и данные, на которых он основан.

## 9. Ключевые бизнес-процессы Core MVP

### 9.1. Создание заказа

В одной транзакции сервер:

1. проверяет роль;
2. валидирует справочник операции;
3. рассчитывает конец слота из норматива, если он не передан;
4. создаёт `public_number`;
5. создаёт заказ `queue`;
6. создаёт status history и audit;
7. создаёт outbox `order.created`;
8. возвращает заказ.

### 9.2. Назначение

Сервер блокирует/перечитывает заказ, автомобиль и пересекающиеся назначения внутри транзакции.

Проверки:

- заказ находится в `queue` или `reassignment`;
- автомобиль `ready`;
- размер заказа поддерживается автомобилем;
- конец позже начала;
- слот не пересекает другое активное назначение;
- автомобиль имеет активную смену и водителя;
- ожидаемая версия заказа совпадает;
- старое активное назначение корректно закрыто.

Пересечение:

```text
newStart < existingEnd AND newEnd > existingStart
```

Срочный заказ:

- создаётся assignment `pending_driver`;
- order → `pending_driver`;
- push уходит на устройство активной смены.

Плановый заказ:

- создаётся assignment `accepted`;
- order → `assigned`;
- активная смена обязательна, но отдельное подтверждение водителя не требуется;
- водитель активной смены сразу получает обновлённый план борта.

### 9.3. Решение водителя

Принять/отклонить может только водитель активной смены назначенного борта.

Принятие:

- assignment → `accepted`;
- order → `assigned`;
- history, audit, outbox.

Отказ:

- assignment → `rejected`;
- order → `queue`;
- `active_assignment_id` очищается;
- сохраняется причина;
- логист получает realtime и push.

### 9.4. Выполнение рейса

Водитель может выполнять переходы только для автомобиля своей смены:

```text
assigned → departed_to_pickup → arrived_pickup → departed_to_destination → completed
```

Каждый переход создаёт history, audit и event. При завершении assignment становится `completed`.

### 9.5. Начало смены

Сервер проверяет:

- роль `driver`;
- активность пользователя;
- принадлежность устройства;
- состояние автомобиля `ready`;
- отсутствие другой активной смены у водителя;
- отсутствие другой активной смены у автомобиля.

Успех:

- создаётся shift `active`;
- `last_vehicle_id` обновляется;
- возвращаются текущие и будущие назначения борта;
- создаётся `shift.started`.

### 9.6. Принудительный перехват борта

Отдельная команда, а не скрытый side effect обычного старта смены.

Тело содержит:

```json
{
  "vehicleId": "uuid",
  "deviceId": "uuid",
  "confirmPhysicalKeys": true,
  "reason": "Предыдущий водитель не завершил смену"
}
```

Сервер:

1. закрывает старую смену `force_ended`;
2. фиксирует исполнителя и причину;
3. создаёт новую смену;
4. уведомляет логиста и предыдущего водителя;
5. создаёт audit.

Право водителя на самостоятельный перехват должно быть конфигурацией. Если отключено, действие выполняет логист/admin.

### 9.7. Завершение смены

Обычное завершение запрещено, если срочный заказ ожидает решения водителя или у борта есть заказ в статусе `departed_to_pickup`, `arrived_pickup` либо `departed_to_destination`. Принятый срочный заказ в статусе `assigned` также блокирует завершение смены. Будущий плановый заказ не блокирует завершение и остаётся назначенным на борт.

Возможные ответы:

- `409 ACTIVE_TRIP_EXISTS`;
- успешное завершение;
- принудительное завершение логистом/admin с причиной;
- аварийное завершение при поломке.

После завершения сервер не удаляет будущие плановые назначения борта.

#### 9.7.1. Выход из аккаунта при активной смене

Выход из аккаунта и завершение смены — разные серверные операции. Backend не имеет права молча закрывать смену при обычном logout и не имеет права молча оставлять её активной, если клиент явно запросил завершение.

| Действие в мобильном приложении | Серверная команда | Смена | Auth-сессия |
| --- | --- | --- | --- |
| Выйти без активной смены | `POST /auth/logout` | отсутствует | отзывается |
| Выйти без завершения смены | `POST /auth/logout` с `activeShiftHandling=preserve` | остаётся активной | отзывается |
| Завершить смену и выйти | `POST /shifts/current/end-and-logout` | завершается | отзывается в той же транзакции |
| Завершить смену, но остаться в аккаунте | `POST /shifts/:id/end` | завершается | остаётся активной |

Если у пользователя есть активная смена, обычный `POST /auth/logout` без явного `activeShiftHandling=preserve` отвечает `409 ACTIVE_SHIFT_CONFIRMATION_REQUIRED`. Это защищает от старого клиента или случайного запроса, который оставит борт занятым без осознанного решения водителя.

При `activeShiftHandling=preserve` сервер:

1. проверяет, что переданный `expectedActiveShiftId` совпадает с текущей активной сменой водителя;
2. отзывает только текущую auth-сессию и закрывает её WebSocket-подключения;
3. не меняет shift, vehicle, assignments и order statuses;
4. записывает audit `auth.logout` с `active_shift_preserved=true` и snapshot идентификаторов смены, борта и устройства;
5. оставляет устройство и push token зарегистрированными.

После повторного входа `GET /shifts/current` возвращает сохранённую активную смену, борт и актуальные задания. Frontend восстанавливает рабочий экран без повторного начала смены.

#### 9.7.2. Атомарное завершение смены и logout

`POST /shifts/current/end-and-logout` является отдельной use-case командой. Она нужна, чтобы не получить промежуточное состояние «смена уже закрыта, но auth-сессия не отозвана» либо «пользователь вышел, но борт остался занят».

В одной транзакции сервер:

1. определяет driver, целевую смену и auth session из access token; клиент не выбирает целевые `driverId`, `vehicleId` или `shiftId`, а `expectedShiftId` используется только как защита от устаревшего состояния;
2. блокирует активную смену, автомобиль и незавершённые назначения этого борта;
3. проверяет `expectedShiftId` и `expectedShiftVersion`;
4. повторно проверяет все блокировки завершения смены;
5. переводит shift в `completed`, устанавливает `ended_at`, `ended_by` и `end_reason=driver_finished`;
6. сохраняет будущие плановые назначения на автомобиле;
7. отзывает текущую auth-сессию;
8. создаёт shift history, audit и outbox `shift.ended`;
9. сохраняет idempotency result и фиксирует транзакцию.

Если любая проверка не прошла, ни смена, ни auth-сессия не изменяются.

Блокировки и ответы:

| Условие | HTTP/code | Обязательные details |
| --- | --- | --- |
| Срочный заказ ждёт решения | `409 PENDING_DRIVER_DECISION` | `shiftId`, `orderId`, `publicNumber`, `currentStatus` |
| Срочный заказ уже принят, но не завершён | `409 ACCEPTED_URGENT_TRIP_EXISTS` | `shiftId`, `orderId`, `publicNumber`, `currentStatus` |
| Рейс уже выполняется | `409 ACTIVE_TRIP_EXISTS` | `shiftId`, `orderId`, `publicNumber`, `currentStatus` |
| Смена изменилась после открытия окна | `409 VERSION_CONFLICT` | `currentVersion` |
| Переданный shift уже не является текущим | `409 ACTIVE_SHIFT_CHANGED` | актуальный `activeShiftId` или `null` |

Для конфликтов рейса сервер возвращает достаточно данных, чтобы приложение показало причину и действие `Повернутися до рейсів`, но не возвращает персональные данные клиента внутри error payload.

### 9.8. Поломка

Операция атомарна:

1. vehicle → `repair`;
2. активная смена → `breakdown`;
3. незавершённые назначения → `superseded`;
4. соответствующие заказы → `reassignment`;
5. у каждого заказа сохраняется причина;
6. создаются history/audit/outbox;
7. логист получает единое событие со списком затронутых заказов.

Если заказ уже `completed` или `cancelled`, он не изменяется.

### 9.9. Санитарная обработка

Логист/admin переводит свободный борт в `sanitation`. Новый рейс назначить нельзя. Завершение возвращает `ready`. Если есть активный рейс, начало обработки отвечает конфликтом.

### 9.10. Отмена

Driver не отменяет заказ. Dispatcher может отменить до начала выполнения согласно бизнес-правилам; logist/admin — в расширенном диапазоне. Отмена закрывает активное assignment и создаёт событие водителю.

## 10. REST API Core MVP

Все пути имеют префикс `/api/v1`.

### 10.1. Auth

#### `POST /auth/login`

```json
{
  "login": "+380671112451",
  "password": "********",
  "device": {
    "installationId": "uuid",
    "platform": "android",
    "appVersion": "1.0.0",
    "buildNumber": "12"
  }
}
```

Ответ после уже завершённого первого входа:

```json
{
  "data": {
    "authenticationStatus": "AUTHENTICATED",
    "accessToken": "...",
    "refreshToken": "...",
    "accessTokenExpiresAt": "2026-07-17T13:00:00Z",
    "user": {
      "id": "uuid",
      "role": "driver",
      "fullName": "Іванов Олексій"
    }
  }
}
```

Если пользователь входит с временным паролем, сервер возвращает
`authenticationStatus = PASSWORD_CHANGE_REQUIRED` и короткоживущий одноразовый
`passwordChangeToken`, но не возвращает обычные access/refresh tokens.

Завершение первого входа:

- `POST /auth/complete-first-login`

Endpoint принимает `passwordChangeToken` и новый пароль. После успешной замены
сервер инвалидирует временный пароль и одноразовый token, устанавливает
`must_change_password = false` и возвращает рабочую auth-сессию.

#### Остальные

- `POST /auth/refresh`
- `POST /auth/logout-all`
- `GET /me`

Деактивация пользователя отзывает refresh-сессии.

#### `POST /auth/logout`

Без активной смены:

```json
{
  "activeShiftHandling": "none"
}
```

С сохранением активной смены:

```json
{
  "activeShiftHandling": "preserve",
  "expectedActiveShiftId": "uuid"
}
```

Допустимые значения `activeShiftHandling`: `none` и `preserve`. Клиентская галочка «Я розумію…» не передаётся как доверенное поле; явный режим `preserve` является серверным подтверждением намерения.

Если клиент передал `preserve`, но указанной активной смены уже нет либо текущая смена имеет другой ID, сервер отвечает `409 ACTIVE_SHIFT_CHANGED` и ничего не отзывает. `POST /auth/logout` идемпотентен для той же подписанной сессии: повтор после успешного logout может вернуть тот же успешный результат, но не даёт этой сессии доступ к другим endpoint.

Успешный ответ:

```json
{
  "data": {
    "loggedOut": true,
    "activeShiftPreserved": true,
    "activeShiftId": "uuid"
  },
  "meta": {
    "requestId": "uuid"
  }
}
```

После ответа клиент удаляет локальные access/refresh tokens. Сервер отзывает текущую token family, закрывает WebSocket этой auth-сессии и не принимает последующие API-команды с отозванной сессией.

### 10.2. Users/admin

- `GET /users`
- `POST /users`
- `GET /users/:id`
- `PATCH /users/:id`
- `POST /users/:id/deactivate`
- `POST /users/:id/activate`
- `POST /users/:id/reset-password`

`POST /users` принимает имя, роль и минимум одно из полей `phone`/`email`. Пароль
генерируется сервером и возвращается plaintext только один раз в
`initialCredentials.temporaryPassword`. `reset-password` повторяет эту выдачу,
отзывает активные auth-сессии пользователя и требует сменить новый временный пароль
при следующем входе. Полный request/response-контракт, ошибки, аудит и тесты описаны
в [`docs/user-provisioning-and-first-login.md`](./user-provisioning-and-first-login.md).

### 10.3. Справочники

- `GET /operation-types`
- `POST /operation-types`
- `PATCH /operation-types/:id`

Изменение нормативной длительности не должно менять уже созданные заказы автоматически.

### 10.4. Создание заказа

#### `POST /orders`

```json
{
  "priority": "urgent",
  "operationTypeId": "uuid",
  "bodySize": "xl",
  "scheduledStartAt": "2026-07-17T06:05:00Z",
  "scheduledEndAt": "2026-07-17T09:35:00Z",
  "pickup": {
    "addressText": "вул. Глибочицька, 18"
  },
  "dropoff": {
    "addressText": "Морг №3, вул. Петра Запорожця, 26"
  },
  "client": {
    "name": "Ігор Бойко",
    "phone": "+380961145720"
  },
  "dispatcherComment": "Вузький двір, заїзд з боку арки"
}
```

В Core MVP координаты не передаются и не требуются.

### 10.5. Чтение заказов

- `GET /orders`
- `GET /orders/:id`
- `GET /orders/:id/history`

Фильтры:

- `status`;
- `priority`;
- `from`/`to`;
- `vehicleId`;
- `driverId`;
- `search` по номеру/клиенту/телефону с учётом прав;
- `cursor`/`limit`.

Driver получает только заказы текущего борта и своей смены/плана.

Для каждого driver-visible заказа с активным назначением сервер обязан вернуть
дополнительный блок:

```json
{
  "driverTrip": {
    "id": "uuid",
    "version": 9,
    "status": "departed_to_pickup"
  }
}
```

`driverTrip.id` — идентификатор для `/driver/trips/:tripId/*`, а
`driverTrip.version` — версия именно рейса для `expectedVersion` этих команд.
`driverTrip.status` — актуальный статус командной сущности; он не должен
отставать от допустимого следующего этапа в `/transition`.
Они не заменяются и не выводятся из `order.id`, `activeAssignment.id` или
версии заказа. Без этой пары мобильный водитель может безопасно показать рейс,
но не может принять его, отказаться или перевести на следующий этап.

Полный точечный контракт endpoint’ов, включая запрет отказа от уже принятого
срочного рейса и запрет произвольного обновления статуса выполняемого заказа,
зафиксирован в `docs/backend-driver-trip-command-contract.md`.

#### Display-данные бортов в истории заказа

`GET /api/v1/orders/{orderId}/history` обязан возвращать display-данные для
обоих значений изменения борта. Передавать только UUID старого борта
недостаточно: после переназначения текущая карточка заказа уже содержит новый
борт, поэтому клиент не может восстановить название старого борта из текущей
проекции.

Для изменения `vehicleId` используйте:

```json
{
  "field": "vehicleId",
  "before": "old-vehicle-uuid",
  "beforeDisplay": "AA 1111 AA",
  "beforeSecondaryDisplay": "Mercedes",
  "after": "new-vehicle-uuid",
  "afterDisplay": "AA 2222 AA",
  "afterSecondaryDisplay": "Cadillac"
}
```

Правила:

- `beforeDisplay` и `afterDisplay` — номер/подпись конкретного борта;
- `beforeSecondaryDisplay` и `afterSecondaryDisplay` — модель борта;
- старое и новое значения должны быть получены из состояния до и после одной
  транзакции переназначения;
- нельзя подставлять в `before` данные текущего борта;
- raw `vehicleId` сохраняется для аудита, но UI использует display-поля;
- для первого назначения `before` может быть `null`, а `after` всё равно обязан
  содержать номер и модель назначенного борта;
- эти поля должны сохраняться и при повторной загрузке истории.

Эквивалентный вложенный формат:

```json
{
  "field": "vehicleId",
  "before": { "id": "old-vehicle-uuid", "plateNumber": "AA 1111 AA", "model": "Mercedes" },
  "after": { "id": "new-vehicle-uuid", "plateNumber": "AA 2222 AA", "model": "Cadillac" }
}
```

Нельзя возвращать только `{ before: "old-vehicle-uuid", after: { ... } }`:
такой ответ снова сделает старый борт нечитаемым.

### 10.6. Редактирование заказа

#### `PATCH /orders/:id`

```json
{
  "expectedVersion": 3,
  "scheduledStartAt": "2026-07-17T06:15:00Z",
  "clientPhone": "+380961145720",
  "dispatcherComment": "Уточнённый комментарий"
}
```

Backend ограничивает редактируемые поля по текущему статусу. Изменение слота назначенного заказа повторно проверяет расписание автомобиля.

Если заказ уже назначен (`assigned + scheduled/confirmed`) и в одном `PATCH`
изменено хотя бы одно поле, влияющее на проверку борта — `priority`,
`serviceClass`, `scheduledAt`, `pickupAddress`, `destinationAddress`,
`operationType`, `deceasedWeightKg` или `dispatcherComment` — сервер сохраняет
изменение и одновременно создаёт или обновляет единственную активную причину
`order_changed` с `source = dispatcher`, `details.changedFields` и
`details.changes[]`. Каждый элемент `changes[]` обязан содержать
`{ field, before, after }`, чтобы detail-экран мог показать не только название
поля, но и фактическое изменение (`Було → Стало`). Текущий
`vehicleId`, assignment и статус заказа не снимаются автоматически.

Повторное сохранение до решения логиста не создаёт вторую активную причину.
Новые критичные поля добавляются к уже накопленным `changedFields` и
`changes[]`; для повторного изменения того же поля сохраняется первоначальное
`before` и обновляется последнее `after`.
Если итоговые значения всех накопленных критичных изменений совпали со
значениями до первой незавершённой правки, тот же `PATCH` атомарно закрывает
`order_changed` с `resolvedBy = dispatcher`. При частичном возврате причина
остаётся активной только для непогашенных изменений.
`order_changed` закрывается через `PATCH /orders/:id` при полном возврате
к исходным значениям, через
`POST /orders/:id/assignment-review/confirm` при сохранении текущего борта или
через logist-only `reassign` после успешной смены борта. История содержит одну запись на одно сохранение
с изменёнными полями, старым и новым значением и автором-диспетчером.

### 10.7. Подходящие автомобили без карт

#### `GET /orders/:id/eligible-vehicles`

Core MVP возвращает доступность по бизнес-логике, но не расстояние.

```json
{
  "data": [
    {
      "vehicleId": "uuid",
      "boardNumber": "12",
      "displayStatus": "free",
      "currentDriver": {
        "id": "uuid",
        "fullName": "Іванов Олексій"
      },
      "eligible": true,
      "blockers": [],
      "nextOrder": null,
      "distanceMeters": null,
      "etaSeconds": null
    },
    {
      "vehicleId": "uuid",
      "boardNumber": "7",
      "displayStatus": "conditionally_free",
      "eligible": false,
      "blockers": [
        {
          "code": "SCHEDULE_OVERLAP",
          "message": "Не успевает до рейса PF-2026-000108"
        }
      ],
      "distanceMeters": null,
      "etaSeconds": null
    }
  ]
}
```

Поля `distanceMeters` и `etaSeconds` резервируются и остаются `null` до Geo-модуля.

### 10.8. Назначение

#### `POST /orders/:id/assign`

```json
{
  "vehicleId": "uuid",
  "scheduledStartAt": "2026-07-17T06:05:00Z",
  "scheduledEndAt": "2026-07-17T09:35:00Z",
  "expectedVersion": 3
}
```

Ответ возвращает обновлённый order, assignment и получателя push, если он существует.

### 10.9. Решение водителя

- `POST /orders/:id/accept`
- `POST /orders/:id/reject`

Reject:

```json
{
  "expectedVersion": 4,
  "reasonCode": "CANNOT_ACCEPT",
  "reasonText": "Техническая проблема"
}
```

### 10.10. Статус рейса

#### `POST /orders/:id/transition`

```json
{
  "targetStatus": "departed_to_pickup",
  "occurredAt": "2026-07-17T06:02:10Z",
  "expectedVersion": 5
}
```

Сервер не доверяет `driverId` или `vehicleId` из body — определяет их по access token и активной смене.

### 10.11. Команды логиста по назначению

- `POST /orders/:id/cancel`
- `POST /orders/:id/reassign`
- `POST /orders/:id/assignment-review/confirm`
- `POST /orders/:id/execution-problems`

`reassign` доступна только до начала выполнения, при
`assigned + scheduled/confirmed`; прежнее назначение получает статус
`superseded`, а audit/history одной транзакции хранит прежний и новый борт для
проекции `Борт: старый → новый`. `cancel-pending` для срочного `pending_driver` сначала закрывает
текущее предложение и возвращает заказ в `waiting_logist`, не создавая второй
offer. `assignment-review/confirm` закрывает только активный `order_changed`.
`execution-problems` допустима только для `in_progress`: создаёт
`manual_attention`, не меняя борт, assignment, статус или этап рейса.

Каждая команда требует `expectedVersion` и `idempotencyKey`, пишет audit/history
и `order.updated` через outbox. В текущем Core MVP эти команды доступны только
логисту; административное назначение отложено до отдельного продуктового
решения.

### 10.12. Vehicles

- `GET /vehicles`
- `GET /vehicles/:id`
- `GET /vehicles/:id/schedule`
- `POST /vehicles/:id/breakdown`
- `POST /vehicles/:id/restore`
- `POST /vehicles/:id/sanitation/start`
- `POST /vehicles/:id/sanitation/finish`
- `PATCH /vehicles/:id`

Fleet response включает `operationalStatus`, `displayStatus`, `activeShift`, `activeOrder`, `nextOrder` и `version`.

Breakdown:

```json
{
  "reason": "Поломка двигателя",
  "expectedVersion": 7
}
```

Ответ включает список заказов, возвращённых в переназначение.

### 10.13. Shifts

- `GET /shifts/current`
- `GET /shifts/active`
- `GET /shifts/:id`
- `POST /shifts/start`
- `POST /shifts/:id/end`
- `POST /shifts/current/end-and-logout`
- `POST /shifts/:id/force-end`
- `POST /shifts/take-over-vehicle`

Start:

```json
{
  "vehicleId": "uuid",
  "deviceId": "uuid"
}
```

Успешный ответ возвращает смену, автомобиль и план борта.

End and logout:

```json
{
  "expectedShiftId": "uuid",
  "expectedShiftVersion": 6
}
```

Успешный ответ:

```json
{
  "data": {
    "loggedOut": true,
    "activeShiftPreserved": false,
    "shift": {
      "id": "uuid",
      "status": "completed",
      "version": 7,
      "endedAt": "2026-07-17T18:20:00Z",
      "endReason": "driver_finished"
    },
    "vehicle": {
      "id": "uuid",
      "displayStatus": "offline"
    }
  },
  "meta": {
    "requestId": "uuid"
  }
}
```

Endpoint требует `Idempotency-Key`. Повтор с тем же ключом и тем же body возвращает исходный результат. Реализация должна учитывать повтор после потери успешного ответа: сохранённый idempotency result можно вернуть для той же подписанной auth-сессии, endpoint и body, даже если эта сессия была отозвана именно первой успешной обработкой этой команды. Любой другой запрос с отозванной сессией отвечает `401`.

### 10.14. Devices

- `POST /devices/register`
- `PATCH /devices/:id/push-token`
- `POST /devices/:id/heartbeat`
- `DELETE /devices/:id`

Heartbeat устройства не является GPS и входит в Core MVP. Он сообщает, что приложение живо, версию приложения и состояние push-регистрации.

## 11. WebSocket Core MVP

### 11.1. Авторизация

WebSocket подключается с действующим access token. Сервер подписывает клиента только на разрешённые каналы.

### 11.2. Доступ по ролям

- dispatcher: заказы и их статусы без данных GPS;
- logist: заказы, автомобили, смены, назначения и инциденты;
- driver: свои устройства, текущая смена и назначения своего борта;
- admin: все операционные события.

### 11.3. Envelope

```json
{
  "id": "uuid",
  "type": "order.assigned",
  "occurredAt": "2026-07-17T06:01:00Z",
  "aggregateType": "order",
  "aggregateId": "uuid",
  "version": 4,
  "data": {
    "orderId": "uuid",
    "publicNumber": "PF-2026-000140",
    "vehicleId": "uuid"
  }
}
```

### 11.4. События Core MVP

- `order.created`;
- `order.updated`;
- `order.assigned`;
- `order.reassigned`;
- `order.driver_accepted`;
- `order.driver_rejected`;
- `order.status_changed`;
- `order.cancelled`;
- `vehicle.status_changed`;
- `vehicle.breakdown`;
- `shift.started`;
- `shift.ended`;
- `shift.force_ended`;
- `shift.taken_over`;
- `device.push_status_changed`.

WebSocket не является долговременной очередью. После переподключения клиент делает REST-resync. События могут доставляться более одного раза; клиент дедуплицирует по `id`.

## 12. Push Core MVP

### 12.1. События

- срочное назначение водителю;
- изменение/отмена его рейса;
- отказ водителя — логисту;
- поломка — логисту;
- аварийное переназначение;
- принудительное завершение смены;
- напоминание о будущем рейсе.

### 12.2. Payload

```json
{
  "title": "Project Fleet",
  "body": "Вам назначен новый срочный рейс",
  "data": {
    "type": "ORDER_ASSIGNED",
    "orderId": "uuid",
    "publicNumber": "PF-2026-000140"
  }
}
```

В push не передаются имя клиента, телефон, полный адрес или комментарии.

### 12.3. Надёжность

- бизнес-транзакция не откатывается из-за ошибки push;
- push создаётся через outbox;
- worker повторяет временные ошибки;
- receipt обрабатывается;
- недействительный токен деактивируется;
- клиент всё равно получает назначение через REST/WebSocket.

### 12.4. Push после logout с сохранением смены

Получатель задания определяется по `device_id` активной смены, а не по наличию открытого access token. Поэтому logout с `activeShiftHandling=preserve` не удаляет device и не деактивирует push token.

Backend продолжает отправлять на это устройство только обезличенные служебные push. Нажатие на push сначала требует повторный вход, затем приложение восстанавливает смену через `GET /shifts/current` и загружает детали заказа с обычной проверкой прав.

## 13. Транзакции и защита от гонок

Обязательные атомарные операции:

- создание заказа + history + audit + outbox;
- назначение + закрытие старого assignment + новый assignment + order status + outbox;
- решение водителя;
- переход статуса;
- начало/перехват/завершение смены;
- завершение смены и отзыв auth-сессии через `end-and-logout`;
- поломка и возврат нескольких заказов;
- отмена.

На уровне базы нужны ограничения:

- уникальный активный shift на driver;
- уникальный активный shift на vehicle;
- один active assignment на order;
- уникальный public order number;
- уникальный event/idempotency key в своей области;
- защита расписания транзакцией и блокировкой строк.

Два логиста, одновременно назначающие один заказ, не должны получить два успешных ответа.

## 14. Background jobs Core MVP

- публикация outbox;
- отправка push;
- обработка push receipts;
- напоминания о рейсах;
- актуализация временных причин внимания: активная `pickup_soon` должна
  переходить в `pickup_overdue`, когда `scheduledAt` наступил;
- тайм-аут срочного подтверждения, если значение будет утверждено;
- очистка истёкших refresh-сессий;
- очистка idempotency records по retention policy;
- контроль зависших unpublished events.

### 14.1. Worker временных причин внимания

Worker работает по серверному времени UTC и обрабатывает только заказы с
активной причиной `pickup_soon` (`resolvedAt = null`). При `scheduledAt <= now`
он атомарно закрывает `pickup_soon` и создаёт `pickup_overdue` для того же
`orderId`. В новой причине сохраняются `detectedAt`, `scheduledAt` и
`details.overdueMinutes`.

Переход разрешён для статусов `waiting_logist`, `assigned` и `in_progress`.
Завершённые и отменённые заказы worker не изменяет. В рамках одной транзакции
также обновляются `order.version`, `updatedAt`, history/audit и transactional
outbox с событием `order.updated`.

Worker должен быть идемпотентным: повторный запуск, retry и параллельные
инстансы не создают вторую активную `pickup_overdue` и не увеличивают версию
повторно для уже обработанного перехода. Для этого используются блокировка
актуальной версии заказа и уникальность активной причины либо эквивалентная
проверка.

Обязательные integration-тесты: граница до/после `scheduledAt`, три рабочих
статуса, terminal-статусы, повторный запуск, корректные `version`/history и
ровно одно событие `order.updated`.

## 15. Безопасность

- отсутствие публичной регистрации;
- безопасный password hashing;
- короткоживущий access token;
- rotation и отзыв refresh token;
- rate limiting login/refresh и чувствительных endpoint;
- RBAC на сервере;
- проверка принадлежности смены/борта;
- секреты только в secret storage/environment;
- запрет чувствительных данных в логах;
- маскирование телефонов в технических логах;
- request ID и аудит;
- валидация всех входных данных;
- ограничение размера body;
- CORS только для разрешённых web-origin;
- резервное копирование;
- разделение dev/staging/production;
- отзыв всех сессий деактивированного пользователя.
- временный пароль возвращается только в ответе создания/сброса и никогда не
  попадает в логи, аудит, push или WebSocket;
- первый вход до смены пароля не создаёт рабочую auth-сессию;
- одноразовый token смены пароля не принимается обычными защищёнными endpoint.

## 16. Наблюдаемость и эксплуатация

Обязательные endpoint:

- `GET /health/live`;
- `GET /health/ready`.

Нужны:

- структурированные логи;
- request ID;
- метрики ошибок и latency;
- количество WebSocket-подключений;
- размер outbox backlog;
- статистика push success/failure;
- алерт на недоступность БД;
- миграции БД;
- автоматический backup и проверка восстановления;
- документированное обновление production.

## 17. Окружения

Минимум:

- `development` — локальная разработка;
- `staging` — интеграция веба/mobile и App Review/TestFlight;
- `production` — реальные данные.

Staging имеет отдельную базу, отдельные токены и тестовые push credentials. Реальные персональные данные не копируются в staging без обезличивания.

## 18. Тесты Core MVP

### 18.1. Unit

- state machines;
- пересечение интервалов;
- вычисляемый статус автомобиля;
- permissions;
- расчёт конца слота;
- eligibility без карт.

### 18.2. Integration

- транзакции назначения;
- уникальные активные смены;
- idempotency;
- optimistic locking;
- outbox;
- push token lifecycle;
- role-based filtering;
- logout с сохранением активной смены;
- атомарный `end-and-logout` и rollback обеих частей при конфликте.

### 18.3. End-to-end

1. диспетчер создаёт заказ;
2. логист видит очередь;
3. водитель начинает смену;
4. логист назначает срочный заказ;
5. водитель получает событие и принимает;
6. проходит статусы;
7. рейс завершается.

Дополнительно:

- отказ водителя;
- плановое назначение с активной сменой без отдельного подтверждения водителя;
- пересечение слотов;
- два параллельных назначения;
- перехват борта;
- завершение смены с активным рейсом;
- выход без завершения смены с последующим восстановлением через новый login;
- успешный `end-and-logout`;
- запрет `end-and-logout` при pending/accepted urgent и выполняемом рейсе;
- повтор `end-and-logout` с тем же idempotency key после имитации потери ответа;
- поломка с несколькими заказами;
- отмена;
- повтор одинакового запроса;
- деактивация пользователя.
- создание пользователя по телефону и отдельно по email;
- обязательная смена временного пароля при первом входе;
- запрет рабочей сессии до смены временного пароля;
- одноразовость token смены пароля;
- административный reset с отзывом активных auth-сессий.

## 19. Критерии приёмки Core MVP

Core backend готов, когда:

- существует OpenAPI-документация;
- миграции создают БД с нуля;
- есть seed для демосценария;
- работают роли и авторизация;
- admin создаёт пользователя по телефону или email и получает временный пароль
  только один раз;
- первый вход требует установить постоянный пароль до доступа к рабочим функциям;
- dispatcher создаёт заказ;
- logist получает очередь;
- driver начинает смену и принимает борт;
- сервер не допускает две активные смены на одном борту;
- плановый заказ назначается на будущий слот при активной смене;
- любое назначение требует активной смены, а срочное дополнительно требует решения водителя;
- водитель может принять/отклонить только свой заказ;
- статусы проходят только разрешённую последовательность;
- временные пересечения блокируются;
- два параллельных назначения не создают дубль;
- поломка атомарно возвращает заказы;
- обычный logout не изменяет активную смену;
- `end-and-logout` атомарно закрывает смену и отзывает auth-сессию;
- WebSocket сообщает изменения;
- push ставится в очередь после назначения;
- повтор с тем же idempotency key безопасен;
- аудит содержит критичные действия;
- staging доступен frontend/mobile-разработчикам;
- карты, GPS и внешний map provider нигде не требуются для работы Core.

## 20. Geo-модуль — второй этап

Этот раздел фиксирует будущий контракт, но не является условием приёмки Core MVP.

### 20.1. Дополнительные сущности

#### `location_points`

- `id`/`event_id`;
- `shift_id`;
- `vehicle_id`;
- `driver_id`;
- `device_id`;
- latitude/longitude;
- accuracy;
- speed;
- heading;
- `recorded_at`;
- `received_at`.

#### `vehicle_latest_locations`

- `vehicle_id`;
- `shift_id`;
- latest point;
- `location_state`;
- время обновления.

`event_id` уникален, чтобы offline-повтор не создавал дубль.

### 20.2. GPS endpoint

#### `POST /locations/batch`

```json
{
  "shiftId": "uuid",
  "deviceId": "uuid",
  "points": [
    {
      "eventId": "uuid",
      "latitude": 50.4501,
      "longitude": 30.5234,
      "accuracyMeters": 12,
      "speedMetersPerSecond": 8.4,
      "headingDegrees": 215,
      "recordedAt": "2026-07-17T12:30:00Z"
    }
  ]
}
```

Сервер берёт driver/vehicle из shift, а не доверяет клиенту. Старые offline-точки могут добавляться в историю, но не заменяют более новую latest location.

### 20.3. Дополнительные endpoint

- `POST /locations/batch`;
- `GET /vehicles/locations/latest`;
- `GET /vehicles/:id/locations/history`;
- `GET /orders/:id/vehicle-candidates`;
- `POST /orders/:id/geocode` либо внутренний geocoding worker.

### 20.4. Актуальность

- fresh: менее 1 минуты;
- delayed: 1–5 минут;
- stale: более 5 минут;
- no_data: координат нет.

Пороги должны быть конфигурацией.

### 20.5. Кандидаты с картами

Существующий Core endpoint `eligible-vehicles` расширяется или заменяется `vehicle-candidates`. Он сохраняет те же blocker codes и добавляет:

- `locationState`;
- `locationRecordedAt`;
- `distanceMeters`;
- `etaSeconds`;
- `routeProvider`;
- `rankingScore`.

Сначала применяются Core-ограничения, затем GPS/ETA. Карта не может разрешить автомобиль, заблокированный расписанием или статусом.

### 20.6. Geo-события

- `vehicle.location_updated`;
- `vehicle.location_delayed`;
- `vehicle.location_stale`;
- `vehicle.location_restored`.

Raw-точки не обязательно отправлять всем клиентам. Для карты достаточно throttled/coalesced latest update.

## 21. Порядок работ backend-разработчика

### Итерация 1

- проект и окружения;
- БД и миграции;
- users/auth sessions/RBAC и обычный logout;
- operation types;
- OpenAPI foundation.

### Итерация 2

- vehicles;
- shifts;
- завершение смены, восстановление после login и `end-and-logout`;
- computed display status;
- устройства.

### Итерация 3

- orders;
- assignments;
- расписание;
- конфликты;
- state machine.

### Итерация 4

- срочные решения;
- поломка;
- санитарная обработка;
- отмена и переназначение;
- аудит/idempotency.

### Итерация 5

- WebSocket;
- outbox;
- push worker;
- staging;
- integration/E2E tests.

После приёмки этих итераций Core MVP считается готовым без карт.

### Geo-итерации

1. GPS ingestion и latest location;
2. карта и realtime location;
3. геокодирование, маршруты и ETA;
4. рейтинг ближайших машин;
5. retention и история маршрутов.

## 22. Обязательные результаты передачи

Backend-разработчик передаёт:

- исходный код;
- OpenAPI 3.x;
- миграции;
- seed/demo data;
- `.env.example` без секретов;
- инструкцию локального запуска;
- инструкцию deployment;
- описание backup/restore;
- коллекцию API-запросов или эквивалент;
- тестовые аккаунты всех ролей;
- список WebSocket-событий;
- список error codes;
- схему БД;
- результаты автоматических тестов;
- staging URL;
- перечень внешних сервисов и расходов.

## 23. Вопросы, которые нужно подтвердить до завершения Core

- Может ли driver самостоятельно перехватывать забытый борт или только logist?
- Какой тайм-аут ответа на срочный заказ?
- Может ли dispatcher отменять уже назначенный заказ?
- Может ли logist корректировать статус вместо driver?
- Какие автомобили поддерживают XL?
- Нужно ли в будущем разрешить плановое назначение на борт без активной смены? Core по умолчанию это запрещает.
- Нужен ли серверный draft заказа в первой версии?
- Как долго хранить audit и завершённые заказы?
- Какие push-события обязательны в первом пилоте?

Эти вопросы не мешают начать инфраструктуру и базовые сущности, но должны быть закрыты до финальной state machine.

## 24. Definition of Done backend

Backend считается завершённым только если бизнес-ограничения реализованы сервером и подтверждены тестами. Наличие CRUD endpoint без транзакций, state machine, idempotency, RBAC, WebSocket/outbox и проверки расписания не считается готовым backend для Project Fleet.

Первая поставка должна полностью работать без карт. Geo-модуль подключается отдельным этапом поверх стабильного Core API.
