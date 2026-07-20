# Project Fleet — первый этап backend: Auth, Driver и Admin

Статус документа: требования для ближайшего этапа интеграции frontend и backend.

Дата актуализации: 20 июля 2026 года.

Связанные документы:

- [Общие требования к backend](./backend-requirements.md)
- [Создание пользователей и первый вход](./user-provisioning-and-first-login.md)

## 1. Что необходимо сделать первым делом

Первый этап backend — не карты, GPS, WebSocket, push-уведомления, кабинет логиста
или полный модуль автомобилей. Сначала необходимо полностью закончить три связанных
контура:

1. **Auth** — вход, первый вход со сменой временного пароля, восстановление сессии,
   refresh и выход.
2. **Driver** — восстановление рабочего состояния водителя, начало смены, получение
   рейсов, выполнение рейса, поломка и завершение смены.
3. **Admin** — создание пользователей, назначение ролей, выдача временного пароля,
   блокировка, активация и сброс пароля.

Эти контуры образуют первый сквозной сценарий:

```text
Администратор создаёт водителя
→ получает одноразовый временный пароль
→ водитель входит по телефону или email
→ обязательно устанавливает постоянный пароль
→ получает рабочую auth-сессию
→ восстанавливает или начинает смену
→ принимает борт
→ получает и выполняет рейс
→ завершает смену или выходит с её сохранением
→ администратор видит состояние пользователя и может сбросить пароль/заблокировать его
```

Пока этот сценарий не работает целиком на реальном сервере, не следует переходить
к realtime, push, логисту, диспетчеру или GPS.

### 1.1. Технический порядок работ backend

Работы необходимо выполнять в следующем порядке.

#### Шаг 1. Общий API-контракт

- добавить общие success/error schemas;
- добавить response schemas для endpoint первого этапа;
- описать ошибки и стабильные бизнес-коды;
- заполнить request DTO;
- добавить `version` и `expectedVersion`;
- документировать `Idempotency-Key`;
- предоставить стабильный staging URL и машинно-читаемый OpenAPI YAML/JSON.

#### Шаг 2. Admin users + Auth

Минимальная административная логика создания пользователя является зависимостью
авторизации: сначала администратор создаёт аккаунт и получает временный пароль,
после чего пользователь может пройти первый вход.

Нужно закончить:

- создание пользователя;
- выдачу временного пароля ровно один раз;
- login по телефону или email;
- обязательную смену временного пароля;
- выдачу access/refresh tokens только после смены пароля;
- `/me`;
- refresh rotation;
- logout/logout-all;
- reset-password;
- activate/deactivate;
- отзыв сессий;
- RBAC и аудит.

#### Шаг 3. Driver read model

До подключения изменяющих команд приложение должно уметь получить:

- текущего пользователя;
- текущее устройство;
- текущую смену или нормальное состояние «смены нет»;
- последнюю завершённую смену;
- прошлый борт;
- список доступных автомобилей;
- текущие и будущие рейсы водителя.

#### Шаг 4. Driver commands

После проверки чтения подключаются по одной:

1. начало смены;
2. завершение смены;
3. принятие срочного заказа;
4. отказ от срочного заказа;
5. переходы рейса;
6. сообщение о поломке;
7. logout с сохранением смены;
8. атомарное завершение смены и logout.

#### Шаг 5. Проверка Admin

- список и карточка пользователей;
- поиск и фильтры;
- редактирование пользователя;
- reset-password;
- deactivate/activate;
- защита последнего активного администратора;
- проверка отзыва сессий;
- проверка audit events.

### 1.2. Что не блокирует первый этап

Следующие задачи выполняются позже и не должны задерживать Auth, Driver и Admin:

- полноценная административная работа с автомобилями;
- кабинет логиста;
- кабинет диспетчера;
- Socket.IO;
- push-уведомления;
- GPS;
- карты;
- расчёт ближайшего автомобиля;
- сложная offline-очередь.

Для сценария водителя на первом этапе достаточно заранее подготовленных seed-автомобилей.
Полный административный модуль автомобилей выполняется отдельным этапом 27–29 июля.

## 2. Текущее состояние backend

По актуальному Swagger архитектурный каркас сделан в правильном направлении:

- сервер и база данных работают;
- опубликован `/docs-yaml`;
- присутствуют 45 путей и 52 операции;
- защищённые endpoint требуют Bearer JWT;
- запрос без токена фактически возвращает `401`;
- фактическая ошибка содержит `code`, `message` и `requestId`;
- публичной регистрации нет;
- присутствуют endpoint Auth, Users, Vehicles, Shifts, Orders, Devices и Audit;
- на основных изменяющих командах водителя предусмотрен `Idempotency-Key`;
- существует отдельная атомарная команда `end-and-logout`.

Однако OpenAPI-контракт пока не готов для frontend-интеграции:

- 20 request DTO описаны как пустые объекты;
- ни у одной из 52 операций нет response schema;
- не описаны ответы `400/401/403/404/409/422/429/500/503`;
- не описаны стабильные бизнес-коды ошибок;
- `servers` в OpenAPI пустой;
- RBAC, транзакции, idempotency и state machine невозможно подтвердить без тестовых
  аккаунтов и seed-данных.

Следовательно, маршруты уже существуют, но frontend пока не должен строить интеграцию
на `any`, `unknown` или догадках о структуре ответов.

## 3. Общий API-контракт первого этапа

### 3.1. Success envelope

Одиночный объект:

```json
{
  "data": {},
  "meta": {
    "requestId": "uuid"
  }
}
```

Список:

```json
{
  "data": [],
  "meta": {
    "requestId": "uuid",
    "nextCursor": null,
    "hasMore": false
  }
}
```

### 3.2. Error envelope

Текущий фактический формат можно сохранить, но его нужно официально описать:

```json
{
  "error": {
    "code": "VEHICLE_ALREADY_OCCUPIED",
    "message": "Автомобиль уже занят другим водителем",
    "details": {},
    "requestId": "uuid"
  }
}
```

Frontend ориентируется на стабильный `error.code`, а не сопоставляет текст сообщения.

### 3.3. Версии и конкурентные изменения

Изменяемые сущности возвращают числовую версию:

```json
{
  "id": "uuid",
  "version": 4
}
```

Команда изменения передаёт ожидаемую версию:

```json
{
  "expectedVersion": 4
}
```

Если сущность уже изменилась, сервер возвращает:

```text
409 VERSION_CONFLICT
```

В `details` должна находиться как минимум актуальная версия.

### 3.4. Идемпотентность

Критические команды принимают обязательный заголовок:

```text
Idempotency-Key: uuid
```

Повтор с тем же ключом и тем же body возвращает исходный результат и не повторяет
операцию. Повтор ключа с другим body возвращает:

```text
409 IDEMPOTENCY_KEY_REUSED
```

## 4. Auth

### 4.1. Что уже сделано правильно

Существуют:

- `POST /api/v1/auth/login`;
- `POST /api/v1/auth/complete-first-login`;
- `POST /api/v1/auth/refresh`;
- `POST /api/v1/auth/logout`;
- `POST /api/v1/auth/logout-all`;
- `GET /api/v1/me`.

Правильно заложены:

- единое поле `login` для телефона или email;
- информация об устройстве при входе;
- платформы `ios`, `android`, `web`;
- отдельный first-login endpoint;
- длина нового пароля 12–128 символов;
- отдельные refresh, logout и logout-all;
- `activeShiftHandling: none | preserve`;
- `expectedActiveShiftId`.

### 4.2. Что необходимо исправить

#### Login response

OpenAPI должен описывать discriminated union из двух результатов.

Первый вход:

```json
{
  "data": {
    "authenticationStatus": "PASSWORD_CHANGE_REQUIRED",
    "passwordChangeToken": "one-time-token",
    "passwordChangeTokenExpiresAt": "2026-07-20T12:15:00Z",
    "user": {
      "id": "uuid",
      "fullName": "Іванов Олексій",
      "role": "driver"
    }
  },
  "meta": {
    "requestId": "uuid"
  }
}
```

В этом ответе нельзя возвращать access/refresh tokens.

Обычный вход:

```json
{
  "data": {
    "authenticationStatus": "AUTHENTICATED",
    "accessToken": "access-token",
    "refreshToken": "refresh-token",
    "accessTokenExpiresAt": "2026-07-20T13:00:00Z",
    "refreshTokenExpiresAt": "2026-08-20T12:00:00Z",
    "user": {
      "id": "uuid",
      "fullName": "Іванов Олексій",
      "role": "driver",
      "isActive": true
    },
    "device": {
      "id": "uuid",
      "installationId": "uuid"
    }
  },
  "meta": {
    "requestId": "uuid"
  }
}
```

Login должен создать или обновить устройство по `installationId` и вернуть серверный
`device.id`. Альтернативно сервер может определять устройство из auth-session во всех
следующих командах, но один вариант нужно выбрать и однозначно описать.

#### Первый вход

1. Admin создаёт пользователя.
2. Backend генерирует временный пароль.
3. Plaintext временного пароля возвращается только один раз.
4. Пользователь входит по телефону или email.
5. Backend нормализует логин и проверяет пароль, активность и rate limit.
6. При `mustChangePassword = true` обычная auth-session не создаётся.
7. Возвращается `PASSWORD_CHANGE_REQUIRED` и короткоживущий одноразовый token.
8. Пользователь отправляет новый пароль в `/auth/complete-first-login`.
9. В одной транзакции меняется password hash, инвалидируются временный пароль и token,
   создаётся auth-session и audit event.
10. Только после этого возвращаются рабочие tokens.

Повторное использование `passwordChangeToken` запрещено.

#### Refresh rotation

Каждый refresh должен:

- проверить session и refresh token;
- отозвать использованный refresh token;
- выпустить новую пару tokens;
- сохранить hash нового refresh token;
- обнаруживать повторное использование старого token;
- при reuse отзывать всю token family;
- запрещать refresh деактивированному пользователю.

Нужно описать результаты для истёкшей, отозванной и скомпрометированной сессии.

#### `/me`

Минимальный ответ:

```json
{
  "data": {
    "id": "uuid",
    "fullName": "Іванов Олексій",
    "role": "driver",
    "phone": "+380671112233",
    "email": null,
    "isActive": true,
    "mustChangePassword": false,
    "lastVehicleId": "uuid",
    "version": 3
  },
  "meta": {
    "requestId": "uuid"
  }
}
```

Роль берётся только с сервера.

#### Logout

Без активной смены:

```json
{
  "activeShiftHandling": "none"
}
```

Выход с сохранением активной смены:

```json
{
  "activeShiftHandling": "preserve",
  "expectedActiveShiftId": "uuid"
}
```

Если активная смена есть, но `preserve` не передан:

```text
409 ACTIVE_SHIFT_CONFIRMATION_REQUIRED
```

Если смена изменилась:

```text
409 ACTIVE_SHIFT_CHANGED
```

Logout отзывает только текущую auth-session, закрывает её WebSocket, но не удаляет
device/push token и не меняет shift при `preserve`.

`logout-all` возвращает количество отозванных сессий.

### 4.3. Обязательные Auth errors

- `INVALID_CREDENTIALS`;
- `PASSWORD_CHANGE_REQUIRED`;
- `PASSWORD_CHANGE_TOKEN_INVALID`;
- `PASSWORD_CHANGE_TOKEN_EXPIRED`;
- `PASSWORD_POLICY_VIOLATION`;
- `USER_INACTIVE`;
- `AUTH_RATE_LIMITED`;
- `SESSION_REVOKED`;
- `REFRESH_TOKEN_EXPIRED`;
- `REFRESH_TOKEN_REUSED`;
- `ACTIVE_SHIFT_CONFIRMATION_REQUIRED`;
- `ACTIVE_SHIFT_CHANGED`.

### 4.4. Обязательные Auth tests

- login по телефону;
- login по email;
- нейтральная ошибка для неизвестного логина и неверного пароля;
- первый login не выдаёт рабочие tokens;
- успешная смена временного пароля;
- запрет повторного использования password-change token;
- обычный login после первого входа;
- refresh rotation;
- reuse detection;
- logout одной сессии;
- logout-all;
- запрет доступа отозванному access token;
- rate limiting;
- вход деактивированного пользователя;
- сохранение активной смены при logout с `preserve`.

## 5. Driver

### 5.1. Что уже сделано правильно

Существуют endpoint:

- чтение автомобилей;
- текущая и активные смены;
- начало, завершение и принудительное завершение смены;
- `take-over-vehicle`;
- атомарный `end-and-logout`;
- получение заказов;
- accept/reject;
- transition;
- breakdown;
- регистрация устройства, push token и heartbeat.

На start/end/end-and-logout/take-over/breakdown/accept/reject/transition уже указан
обязательный `Idempotency-Key`. Это правильное решение.

### 5.2. Что необходимо исправить

Необходимо заполнить:

- `VehicleCommandDto`;
- `StartShiftDto`;
- `EndAndLogoutDto`;
- `TakeOverVehicleDto`;
- `EndShiftDto`;
- `ForceEndShiftDto`;
- `OrderDecisionDto` либо отдельные Accept/Reject DTO;
- `TransitionOrderDto`;
- `RegisterDeviceDto`;
- `PushTokenDto`;
- `HeartbeatDto`.

#### Vehicles read

Водителю возвращается безопасный DTO:

```json
{
  "id": "uuid",
  "boardNumber": "12",
  "model": "Mercedes-Benz Vito",
  "plateNumber": "AA 1234 BB",
  "operationalStatus": "ready",
  "displayStatus": "free",
  "supportsStandard": true,
  "supportsXl": false,
  "version": 4,
  "activeShiftId": null,
  "currentDriver": null
}
```

Для занятого борта `currentDriver` содержит только `id` и `fullName`. Водитель не
получает полный список пользователей, телефоны или email других сотрудников.

#### Current/last shift

Если активной смены нет, рекомендованный ответ `/shifts/current`:

```json
{
  "data": null,
  "meta": {
    "requestId": "uuid"
  }
}
```

Если смена есть, ответ содержит shift, vehicle и актуальные orders.

Нужен способ получить последнюю завершённую смену, например:

```text
GET /shifts/my/last-completed
```

Она нужна для прошлого борта, уведомления о force-end/breakdown и восстановления
состояния после повторного входа.

#### Start shift

```json
{
  "vehicleId": "uuid",
  "deviceId": "uuid",
  "confirmPhysicalKeys": true,
  "expectedVehicleVersion": 4
}
```

Backend проверяет:

- actor активен и имеет роль `driver`;
- device принадлежит actor;
- vehicle существует и имеет `ready`;
- у driver нет другой active shift;
- у vehicle нет другой active shift;
- версия vehicle актуальна.

Одна транзакция создаёт shift, связывает driver/vehicle/device, обновляет
`lastVehicleId`, фиксирует получение ключей и возвращает shift, vehicle и план рейсов.

Два параллельных start на один борт должны создать только одну смену.

#### Driver orders scope

Backend определяет driver и vehicle из access token и active shift. Клиент не передаёт
доверенные `driverId` или `vehicleId`.

Водитель получает только:

- pending urgent своего борта;
- принятый или выполняемый рейс;
- будущие плановые рейсы борта;
- завершённые рейсы текущей смены.

Не возвращаются очередь логиста, чужие назначения и чужие клиенты.

#### Urgent decision

Backend возвращает абсолютный deadline:

```json
{
  "driverDecisionDeadlineAt": "2026-07-20T12:31:30Z"
}
```

Именно сервер запрещает позднее решение и гарантирует одно решение.

Accept:

```json
{
  "expectedVersion": 4
}
```

Reject:

```json
{
  "expectedVersion": 4,
  "reasonCode": "cannot_arrive_on_time",
  "comment": null
}
```

Для `other` непустой comment обязателен.

До принятия urgent backend скрывает `customerName`, `customerPhone` и закрытые детали.
После завершения рейса PII снова не возвращается в обычном driver list.

#### Trip transition

Допустима только цепочка:

```text
assigned
→ departed_to_pickup
→ arrived_pickup
→ departed_to_destination
→ completed
```

Request:

```json
{
  "targetStatus": "departed_to_pickup",
  "occurredAt": "2026-07-20T12:35:00Z",
  "expectedVersion": 5
}
```

Backend запрещает пропуск шага, движение назад, изменение чужого рейса и второй
одновременно выполняемый рейс одного борта.

#### End shift

```json
{
  "expectedShiftVersion": 5
}
```

Завершение блокируют:

- pending urgent;
- принятый, но не завершённый urgent;
- `departed_to_pickup`;
- `arrived_pickup`;
- `departed_to_destination`.

Будущий плановый `assigned` не блокирует завершение и остаётся на автомобиле.

#### End-and-logout

В одной транзакции сервер:

1. проверяет `expectedShiftId` и `expectedShiftVersion`;
2. блокирует shift, vehicle и незавершённые назначения;
3. повторно проверяет блокирующие рейсы;
4. завершает shift;
5. сохраняет будущие плановые назначения;
6. отзывает текущую auth-session;
7. создаёт history, audit и outbox event;
8. сохраняет idempotency result.

Если проверка не прошла, ни shift, ни auth-session не изменяются.

#### Breakdown

```json
{
  "reasonCode": "engine",
  "comment": null,
  "expectedVersion": 7
}
```

Одна транзакция:

- переводит vehicle в `repair`;
- завершает shift с `endReason = breakdown`;
- возвращает незавершённые orders в reassignment;
- не меняет completed/cancelled orders;
- создаёт audit и event;
- возвращает vehicle, shift и `reassignedOrderIds`.

#### Take-over

По умолчанию самостоятельный take-over для driver лучше выключить. Команду выполняет
logist/admin. Если водитель получает это право, оно включается конфигурацией и требует
`confirmPhysicalKeys`, причину, version и Idempotency-Key.

### 5.3. Обязательные Driver errors

- `VEHICLE_NOT_FOUND`;
- `VEHICLE_NOT_READY`;
- `VEHICLE_ALREADY_OCCUPIED`;
- `DRIVER_ALREADY_HAS_ACTIVE_SHIFT`;
- `DEVICE_NOT_OWNED`;
- `ORDER_NOT_ASSIGNED_TO_ACTIVE_SHIFT`;
- `ORDER_NOT_PENDING_DRIVER`;
- `DRIVER_DECISION_EXPIRED`;
- `INVALID_REJECTION_REASON`;
- `REJECTION_COMMENT_REQUIRED`;
- `INVALID_ORDER_TRANSITION`;
- `ACTIVE_TRIP_EXISTS`;
- `PENDING_DRIVER_DECISION`;
- `ACCEPTED_URGENT_TRIP_EXISTS`;
- `ACTIVE_SHIFT_CHANGED`;
- `VERSION_CONFLICT`;
- `IDEMPOTENCY_KEY_REUSED`.

### 5.4. Обязательные Driver tests

- start shift на свободном борту;
- запрет start на repair/sanitation/inactive;
- два водителя одновременно выбирают один борт;
- один водитель пытается открыть две смены;
- повтор start с тем же idempotency key;
- потеря ответа после успешного start и безопасный повтор;
- восстановление смены после login;
- accept/reject urgent;
- серверный timeout urgent;
- запрет решения чужим водителем;
- все разрешённые transitions;
- запрет пропуска и возврата статуса;
- запрет второго активного рейса;
- запрет end при активном рейсе;
- успешный end;
- logout с сохранением смены;
- успешный end-and-logout;
- rollback end-and-logout при конфликте;
- breakdown с переназначением незавершённых заказов;
- сокрытие PII.

## 6. Admin

### 6.1. Что уже сделано правильно

Существуют:

- `GET /users`;
- `POST /users`;
- `GET /users/:id`;
- `PATCH /users/:id`;
- `POST /users/:id/deactivate`;
- `POST /users/:id/activate`;
- `POST /users/:id/reset-password`.

Правильно, что нет публичной регистрации и физического DELETE пользователя. История
рейсов и смен должна сохранять ссылки на деактивированный аккаунт.

### 6.2. Что необходимо исправить

#### CreateUserDto

Сейчас `phone` и `email` ошибочно описаны как `object`. Они должны быть
`string | null`.

```json
{
  "fullName": "Іванов Олексій",
  "role": "driver",
  "phone": "+380671112233",
  "email": null
}
```

Правила:

- обязательны fullName и role;
- обязателен минимум phone или email;
- допустимы оба;
- phone/email нормализуются и уникальны;
- password не принимается — генерируется сервером.

Create response:

```json
{
  "data": {
    "user": {
      "id": "uuid",
      "fullName": "Іванов Олексій",
      "role": "driver",
      "phone": "+380671112233",
      "email": null,
      "isActive": true,
      "mustChangePassword": true,
      "version": 1
    },
    "initialCredentials": {
      "login": "+380671112233",
      "temporaryPassword": "generated-secret",
      "expiresAt": "2026-07-27T12:00:00Z"
    }
  },
  "meta": {
    "requestId": "uuid"
  }
}
```

`temporaryPassword` возвращается ровно один раз и не появляется в GET, audit или logs.

#### UpdateUserDto

Сейчас DTO пустой. Требуются:

```json
{
  "fullName": "Новое имя",
  "role": "driver",
  "phone": "+380671112234",
  "email": null,
  "expectedVersion": 3
}
```

Изменение phone/email отзывает рабочие сессии. Изменение роли driver с активной
сменой рекомендуется блокировать до её завершения. Нельзя деактивировать или
понизить последнего активного admin.

#### Users list/card

`GET /users` поддерживает:

- `role`;
- `isActive`;
- `mustChangePassword`;
- `search`;
- `cursor`;
- `limit`.

User DTO содержит:

- `id`;
- `fullName`;
- `role`;
- `phone`;
- `email`;
- `isActive`;
- `mustChangePassword`;
- `lockedUntil`;
- `version`;
- `createdAt`;
- `updatedAt`.

Password hash, temporary password и tokens никогда не возвращаются.

#### Reset password

Сервер:

- генерирует новый временный пароль;
- устанавливает `mustChangePassword = true`;
- инвалидирует старые credentials и password-change tokens;
- отзывает все auth-sessions;
- закрывает WebSocket;
- записывает audit;
- возвращает новый plaintext password только один раз.

```json
{
  "data": {
    "userId": "uuid",
    "temporaryPassword": "new-secret",
    "expiresAt": "2026-07-27T12:00:00Z",
    "sessionsRevoked": 2
  },
  "meta": {
    "requestId": "uuid"
  }
}
```

Активная смена водителя при reset не завершается скрыто.

#### Deactivate/activate

Deactivate:

- запрещает login/refresh;
- отзывает auth-sessions;
- закрывает WebSocket;
- сохраняет пользователя и историю;
- записывает audit;
- не закрывает активную shift скрытым side effect;
- при активной смене возвращает её ID, чтобы logist/admin отдельно выполнил force-end.

Нельзя деактивировать последнего активного admin.

#### Admin sessions

Для просмотра и ручного управления сессиями нужны:

```text
GET  /users/:id/sessions
POST /users/:id/sessions/:sessionId/revoke
POST /users/:id/sessions/revoke-all
```

Этот экран можно перенести после первого релиза Admin, но reset и deactivate уже сейчас
обязаны отзывать все сессии и возвращать `sessionsRevoked`.

#### RBAC

Backend обязан проверить не только Bearer JWT, но и роль:

- только admin управляет пользователями;
- driver, logist и dispatcher получают `403`;
- пользователь не может повысить собственную роль;
- driver может менять только свою shift и orders своего борта;
- admin-действия фиксируются в audit.

### 6.3. Обязательные Admin errors

- `ADMIN_ROLE_REQUIRED`;
- `LOGIN_IDENTIFIER_REQUIRED`;
- `PHONE_INVALID`;
- `EMAIL_INVALID`;
- `PHONE_ALREADY_IN_USE`;
- `EMAIL_ALREADY_IN_USE`;
- `USER_ALREADY_EXISTS`;
- `USER_NOT_FOUND`;
- `USER_INACTIVE`;
- `LAST_ACTIVE_ADMIN`;
- `ACTIVE_SHIFT_EXISTS`;
- `VERSION_CONFLICT`.

### 6.4. Обязательные Admin tests

- создание по телефону;
- создание по email;
- создание с обоими идентификаторами;
- запрет создания без phone/email;
- уникальность нормализованных phone/email;
- plaintext temporary password только в create/reset response;
- список/карточка не содержат secrets;
- update с expectedVersion;
- VERSION_CONFLICT;
- reset отзывает сессии;
- deactivate отзывает сессии, но не закрывает shift;
- запрет управления users для driver/logist/dispatcher;
- запрет удаления/понижения последнего admin;
- обязательные audit events.

## 7. Test accounts и seed-данные

Для приёмки backend должен предоставить:

- admin;
- driver, который ещё не сменил временный пароль;
- обычный driver с постоянным паролем;
- второй driver для конкурентных тестов;
- деактивированный user;
- свободный автомобиль;
- занятый автомобиль;
- автомобиль в `repair`;
- автомобиль в `sanitation`;
- активную shift;
- последнюю завершённую/force-ended shift;
- pending urgent order;
- принятый urgent order;
- выполняемый trip;
- будущий planned order.

Также нужен безопасный способ повторно восстановить seed-состояние после тестов.

## 8. Критерии готовности первого этапа

Первый этап backend считается готовым, когда выполняется весь сценарий:

1. Admin создаёт driver по телефону или email.
2. Backend один раз возвращает временный пароль.
3. Driver входит и получает `PASSWORD_CHANGE_REQUIRED`, но не рабочие tokens.
4. Driver задаёт постоянный пароль и получает рабочую session.
5. Повторное использование временного пароля/token невозможно.
6. `/me` возвращает роль и профиль.
7. Driver получает состояние без активной shift.
8. Driver выбирает свободный seed-автомобиль и начинает shift.
9. Второй driver не может занять тот же автомобиль.
10. Driver получает только свои orders.
11. Driver принимает/отклоняет urgent с серверным deadline.
12. Driver выполняет разрешённую последовательность статусов.
13. Active trip блокирует завершение shift.
14. Breakdown атомарно завершает shift и возвращает orders в reassignment.
15. Logout с `preserve` оставляет shift активной.
16. Повторный login восстанавливает shift и orders.
17. End-and-logout атомарно завершает shift и отзывает session.
18. Admin сбрасывает пароль и все sessions пользователя отзываются.
19. Admin деактивирует пользователя, но active shift не закрывается скрыто.
20. Все конфликты имеют документированные HTTP/status codes и `requestId`.

## 9. Что backend должен передать frontend

После завершения первого этапа необходимо передать:

- стабильный HTTPS staging URL;
- ссылку на Swagger;
- прямую ссылку на актуальный OpenAPI YAML/JSON;
- changelog реализованных изменений;
- test accounts;
- описание seed-сценариев;
- способ сбросить test data;
- список enum и бизнес-кодов;
- результаты backend unit/integration/e2e tests.

После этого frontend выполняет интеграцию в порядке:

```text
API transport
→ Auth
→ secure token storage и refresh
→ /me
→ Driver read model
→ Driver commands
→ Admin users
→ следующий этап автомобилей
```

