# Project Fleet — доработки backend после аудита Auth и мобильной админ-зоны

**Дата:** 23 июля 2026 года  
**Получатель:** backend-разработчик  
**Приоритет:** P0 — до переключения мобильного приложения на staging API

## 1. Цель этого этапа

В мобильном приложении уже подготовлена новая логика авторизации и onboarding
администратора. Backend должен реализовать и опубликовать контракт, при котором
возможен безопасный сквозной сценарий:

```text
Создание admin внутренним механизмом
→ служебный login + временный пароль
→ обязательная смена временного пароля
→ ограниченная сессия admin
→ заполнение имени, фамилии и телефона
→ profileCompleted=true и отключение служебного login
→ мобильная административная зона
→ дальнейший вход только по телефону и личному паролю.
```

Для работников сценарий другой:

```text
Admin создаёт driver / logist / dispatcher
→ backend возвращает временный пароль один раз
→ worker входит по телефону и временному паролю
→ обязательная смена пароля
→ обычная сессия и рабочая зона по роли.
```

Email является дополнительным контактом. Он не используется для входа и не
заменяет обязательный номер телефона.

## 2. Результат аудита текущего Swagger

В опубликованном API уже есть значимая часть старой административной логики:

- Auth: login, complete-first-login, refresh, logout, logout-all, `GET /me`;
- Worker API: list, detail, activity, create, edit, reset password,
  activate/deactivate и sessions;
- `GET /api/v1/admin/overview`;
- success/error envelope, bearer security scheme, часть `Idempotency-Key` и
  `expectedVersion`.

Однако текущий контракт ещё не соответствует актуальной архитектуре onboarding:

1. Нет `POST /api/v1/me/complete-profile`.
2. В `User` и `GET /me` отсутствует `profileCompleted`.
3. В `User` отсутствуют `firstName` и `lastName`; одного `fullName` недостаточно
   для обязательного профиля нового admin.
4. Login contract не фиксирует phone-only вход workers и особые правила bootstrap
   login администратора.
5. `POST /auth/complete-first-login` не принимает `device`.
6. В `CreateUserDto` и `UpdateUserDto` поля `phone`/`email` опубликованы как
   `object | null`, а не как строки; `phone` не required при создании worker.
7. Нет стабильного машиночитаемого `GET /openapi.json`: текущий адрес возвращает
   404, а спецификация встроена в Swagger UI.

Поэтому frontend пока не переключается целиком на HTTP-режим.

### 2.1. Статус интеграции мобильной админ-зоны

Структура административного API в Swagger уже предусмотрена:

```text
GET  /api/v1/users
GET  /api/v1/users/:id
GET  /api/v1/users/:id/activity
POST /api/v1/users
PATCH /api/v1/users/:id
POST /api/v1/users/:id/reset-password
POST /api/v1/users/:id/activate
POST /api/v1/users/:id/deactivate
GET  /api/v1/users/:id/sessions
POST /api/v1/users/:id/sessions/:sessionId/revoke
POST /api/v1/users/:id/sessions/revoke-all
GET  /api/v1/admin/overview
```

Это означает, что API-каркас для мобильной админ-зоны есть. Но наличие маршрута в
Swagger не подтверждает реальную безопасность, транзакционность или соответствие
правилам роли.

**До выполнения P0 frontend продолжает использовать mock-данные.**

Допустимая первая HTTP-интеграция после исправления DTO и предоставления
завершившего onboarding test-admin:

```text
GET /api/v1/users
GET /api/v1/users/:id
GET /api/v1/users/:id/activity
```

Перед этим backend должен подтвердить integration/API tests, что:

- `phone` и `email` — корректные строки в DTO, а phone обязателен для worker;
- admin исключён из list, search, role filter и detail Worker API;
- driver, logist и dispatcher получают `403` на admin endpoints;
- user без phone не может быть создан;
- search, pagination и статусы WorkerDto возвращают документированные данные.

Следующие изменяющие сценарии **не подключать** до отдельного подтверждения
backend-тестами и staging-проверкой:

```text
POST  /api/v1/users
PATCH /api/v1/users/:id
POST  /api/v1/users/:id/reset-password
POST  /api/v1/users/:id/activate
POST  /api/v1/users/:id/deactivate
POST  /api/v1/users/:id/sessions/:sessionId/revoke
POST  /api/v1/users/:id/sessions/revoke-all
```

Для этих команд нужно доказать, что работают:

- выдача plaintext временного пароля ровно один раз;
- нормализация и уникальность phone;
- `Idempotency-Key`;
- `expectedVersion` и `409 VERSION_CONFLICT` с `details.currentVersion`;
- отзыв sessions и password-change tokens после reset, deactivate, смены role и
  security-sensitive изменения phone;
- audit event без секретов;
- транзакционность бизнес-изменения и audit;
- запрет неявно завершать active shift или снимать закреплённый автомобиль.

`GET /api/v1/admin/overview` также оставляется на mock-данных, пока backend не
предоставит тесты, seed-данные и подтверждение, что метрики рассчитываются из
реальных данных, а не являются placeholder-значениями.

## 3. P0. Новая архитектура авторизации

### 3.1. Данные пользователя

Добавить в доменную модель и в миграции:

```text
first_name                 nullable для незавершённого admin
last_name                  nullable для незавершённого admin
phone                      nullable только для незавершённого admin
email                      nullable
must_change_password       NOT NULL
profile_completed          NOT NULL
is_active                  NOT NULL
version                    NOT NULL
```

Для API канонические поля пользователя:

```ts
interface CurrentUserDto {
  id: string;
  role: 'admin' | 'driver' | 'logist' | 'dispatcher';
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  email: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  profileCompleted: boolean;
  version: number;
}
```

`fullName` можно временно отдавать как вычисляемое поле для совместимости, но он
не должен быть единственным способом получить имя и фамилию.

Правила базы данных:

- телефон хранится в нормализованном E.164;
- нормализованный телефон уникален глобально, включая деактивированные аккаунты;
- email нормализуется через trim + lowercase и может быть `null`;
- worker всегда имеет телефон;
- телефон может быть `null` только у admin до `profileCompleted=true`;
- временный и постоянный пароль хранятся только как hash.

### 3.2. Bootstrap login администратора

Admin нельзя создавать через публичный `POST /api/v1/users`. Нужен только
контролируемый внутренний механизм: migration, seed, CLI command, internal tool
или super-admin flow.

Нужна сущность, например `admin_bootstrap_logins`:

```text
id
user_id
login
normalized_login
is_active
expires_at
deactivated_at
created_at
```

Требования:

- bootstrap login создаётся только для `role=admin`;
- он уникален, нормализован и не похож на телефон/email;
- worker не может иметь bootstrap login;
- plaintext временного пароля возвращается только один раз и не попадает в audit,
  логи, telemetry или error payload;
- после завершения профиля login деактивируется, а не становится новым способом
  восстановления доступа.

### 3.3. `POST /api/v1/auth/login`

Оставить единое поле `login`, но зафиксировать серверные правила:

```text
значение похоже на телефон
→ нормализовать E.164 и искать пользователя по phone

иначе
→ искать только активный bootstrap login незавершённого admin
```

Email на этом endpoint не используется.

Требования:

- active bootstrap login принимается только у admin с `profileCompleted=false`;
- driver, logist и dispatcher входят только по телефону;
- неактивный аккаунт: `403 USER_INACTIVE`;
- неверный телефон, пароль, несуществующий или отключённый bootstrap login:
  одинаковый нейтральный `401 INVALID_CREDENTIALS`;
- если `mustChangePassword=true`, не выдавать access/refresh tokens;
- обязательная смена пароля возвращает:

```json
{
  "data": {
    "authenticationStatus": "PASSWORD_CHANGE_REQUIRED",
    "passwordChangeToken": "opaque-one-time-token",
    "expiresAt": "2026-07-23T12:00:00Z"
  },
  "meta": { "requestId": "uuid" }
}
```

Название срока жизни должно быть единым во всех слоях: использовать `expiresAt`,
а не одновременно `expiresAt` и `passwordChangeTokenExpiresAt`.

После завершения onboarding попытка войти по старому bootstrap login должна
вернуть только `401 INVALID_CREDENTIALS`.

### 3.4. `POST /api/v1/auth/complete-first-login`

Обновить request DTO:

```json
{
  "passwordChangeToken": "opaque-one-time-token",
  "newPassword": "new-personal-password",
  "device": {
    "installationId": "uuid",
    "platform": "ios",
    "appVersion": "1.0.0",
    "buildNumber": "1"
  }
}
```

В одной транзакции endpoint должен:

1. проверить одноразовость, срок и hash passwordChangeToken;
2. обновить password hash;
3. установить `mustChangePassword=false`;
4. инвалидировать временный пароль и passwordChangeToken;
5. создать сессию для указанного device;
6. выдать обычную пару access/refresh token;
7. записать безопасный audit event.

Ошибки:

```text
PASSWORD_CHANGE_TOKEN_INVALID
PASSWORD_CHANGE_TOKEN_EXPIRED
USER_INACTIVE
```

Для нового admin созданная сессия ограничена до заполнения профиля.

### 3.5. `GET /api/v1/me`

Это единственный источник истины для маршрутизации mobile frontend. Он всегда
возвращает `CurrentUserDto`, включая явное `profileCompleted`.

Пример незавершённого admin:

```json
{
  "data": {
    "id": "uuid",
    "role": "admin",
    "firstName": null,
    "lastName": null,
    "phone": null,
    "email": null,
    "isActive": true,
    "mustChangePassword": false,
    "profileCompleted": false,
    "version": 1
  },
  "meta": { "requestId": "uuid" }
}
```

Для worker `profileCompleted` также возвращается явно и равно `true` после
успешной смены временного пароля.

### 3.6. `POST /api/v1/me/complete-profile`

Этот endpoint обязателен и сейчас отсутствует.

```text
POST /api/v1/me/complete-profile
Authorization: Bearer <access-token>
Idempotency-Key: <uuid>
```

Request:

```json
{
  "firstName": "Ігор",
  "lastName": "Дишук",
  "phone": "+380671112233",
  "email": "igor@example.com"
}
```

Правила:

- доступен только `role=admin` при `profileCompleted=false`;
- `firstName`, `lastName`, `phone` обязательны после trim;
- `email` необязателен;
- phone нормализуется в E.164 и проверяется на глобальную уникальность;
- email нормализуется;
- повторное выполнение имеет стабильный документированный результат:
  предпочтительно `409 PROFILE_ALREADY_COMPLETED`;
- используется `Idempotency-Key`;
- в одной транзакции сохраняются профиль, `profileCompleted=true`, отключение
  bootstrap login и audit event.

Ответ:

```json
{
  "data": {
    "user": {
      "id": "uuid",
      "role": "admin",
      "firstName": "Ігор",
      "lastName": "Дишук",
      "phone": "+380671112233",
      "email": "igor@example.com",
      "mustChangePassword": false,
      "profileCompleted": true,
      "version": 2
    },
    "bootstrapLoginDisabled": true
  },
  "meta": { "requestId": "uuid" }
}
```

### 3.7. Ограниченный admin до завершения профиля

Пока одновременно выполняется:

```text
role=admin AND profileCompleted=false
```

разрешить только:

```text
GET  /api/v1/me
POST /api/v1/me/complete-profile
POST /api/v1/auth/refresh
POST /api/v1/auth/logout
POST /api/v1/auth/logout-all
```

Все business endpoints, включая `/users`, `/admin/overview`, автомобили, заказы,
смены и audit, должны возвращать:

```text
403 PROFILE_COMPLETION_REQUIRED
```

Это обязан проверять backend guard, а не mobile frontend.

## 4. P0. Исправление Worker API для админ-зоны

### 4.1. Создание worker

`POST /api/v1/users` доступен только завершившему onboarding admin.

Новый request DTO:

```ts
interface CreateWorkerDto {
  firstName: string;
  lastName: string;
  role: 'driver' | 'logist' | 'dispatcher';
  phone: string;
  email: string | null;
}
```

Требования:

- `phone` — required `string`, а не `object` и не optional;
- `email` — `string | null`, а не `object`;
- `role=admin` нельзя передать ни при create, ни при patch;
- server создаёт temporary password сам;
- пароль клиента не принимается;
- создаются user, password hash и audit event в одной транзакции;
- после create: `isActive=true`, `mustChangePassword=true`,
  `profileCompleted=true`;
- `initialCredentials.temporaryPassword` возвращается только в исходном create
  response и нигде больше;
- повтор того же `Idempotency-Key` не создаёт второго пользователя.

Если временно сохраняется поле `fullName` ради совместимости, backend должен всё
равно хранить и возвращать отдельные `firstName` / `lastName` для нового контракта.

### 4.2. Чтение и исключение admin из Worker API

Следующие endpoints предназначены только для worker roles:

```text
GET    /api/v1/users
GET    /api/v1/users/:id
GET    /api/v1/users/:id/activity
PATCH  /api/v1/users/:id
POST   /api/v1/users/:id/reset-password
POST   /api/v1/users/:id/activate
POST   /api/v1/users/:id/deactivate
GET    /api/v1/users/:id/sessions
POST   /api/v1/users/:id/sessions/:sessionId/revoke
POST   /api/v1/users/:id/sessions/revoke-all
```

Обязательные server-side правила:

- доступ вызывает только завершивший onboarding admin;
- driver, logist и dispatcher получают `403`;
- список и поиск никогда не возвращают `role=admin`;
- `GET /users?role=admin` возвращает `422 INVALID_WORKER_ROLE`;
- `POST`/`PATCH` с `role=admin` отклоняются `422 INVALID_WORKER_ROLE` либо
  `403 USER_ROLE_FORBIDDEN` — выбрать один код и использовать везде;
- запрос к admin ID не раскрывает данные: выбрать единый `404 USER_NOT_FOUND`
  или `403 USER_ROLE_FORBIDDEN`;
- `WorkerDto.role` содержит только `driver | logist | dispatcher`.

### 4.3. Update, reset, activate и deactivate

Сохранить и подтвердить следующие правила:

- PATCH требует `expectedVersion`; конфликт: `409 VERSION_CONFLICT` с
  `details.currentVersion`;
- изменение телефона нормализуется, проверяется на уникальность и отзывает
  нужные рабочие sessions;
- смена роли запрещена при active shift или закреплённом автомобиле;
- смена роли отзывает sessions;
- reset password создаёт новый временный пароль, отзывает sessions и
  password-change tokens, но не завершает смену скрыто;
- deactivate блокируется при active shift, не снимает автомобиль скрыто и
  отзывает sessions/tokens после успеха;
- activate не создаёт session, shift или online status;
- каждая mutation создаёт audit event атомарно с бизнес-изменением;
- все команды используют `Idempotency-Key` и имеют одинаковое поведение при
  повторе.

## 5. P0. OpenAPI, ошибки и staging

### 5.1. Опубликовать стабильный OpenAPI

Добавить:

```text
GET /openapi.json
```

Он должен быть получен из того же backend commit, который развёрнут на staging.
Не использовать как контракт только JavaScript-файл Swagger UI.

В `servers` указать актуальный staging base URL, а не только:

```text
http://localhost:4000/api/v1
```

### 5.2. Описать DTO и ошибки

В OpenAPI нужны реальные request/response schemas, nullable-поля, enums,
security requirements, `Idempotency-Key`, `expectedVersion` и примеры без
настоящих паролей или токенов.

`ErrorEnvelope`:

```json
{
  "error": {
    "code": "VERSION_CONFLICT",
    "message": "Safe message",
    "details": { "currentVersion": 8 },
    "requestId": "uuid"
  }
}
```

Минимальные стабильные коды нового этапа:

```text
INVALID_CREDENTIALS
USER_INACTIVE
PASSWORD_CHANGE_TOKEN_INVALID
PASSWORD_CHANGE_TOKEN_EXPIRED
PROFILE_COMPLETION_REQUIRED
PROFILE_ALREADY_COMPLETED
USER_PHONE_ALREADY_EXISTS
PHONE_REQUIRED
PHONE_INVALID
INVALID_WORKER_ROLE
USER_ROLE_FORBIDDEN
USER_NOT_FOUND
VERSION_CONFLICT
VALIDATION_ERROR
SESSION_REVOKED
```

Sensitive responses с credentials должны отдавать:

```text
Cache-Control: no-store
```

Login должен иметь rate limiting. Access token, refresh token, passwordChangeToken,
plaintext password и password hash не должны попадать в логи, audit или examples.

## 6. Обязательные тесты до передачи frontend

Нужны реально запускаемые integration/API tests, а не только описанные Swagger
schemas.

Минимальная матрица:

1. Bootstrap admin создаётся только внутренним механизмом; worker bootstrap login
   получить не может.
2. Новый admin: login → PASSWORD_CHANGE_REQUIRED → complete-first-login →
   `/me.profileCompleted=false` → complete-profile → `/me.profileCompleted=true`.
3. После onboarding вход по bootstrap login возвращает `401 INVALID_CREDENTIALS`,
   вход по телефону работает.
4. Незавершённый admin получает `403 PROFILE_COMPLETION_REQUIRED` на `/users`,
   `/admin/overview`, orders, shifts, vehicles и audit.
5. Worker создаётся только с телефоном; phone/email нормализуются; повтор телефона,
   включая деактивированный аккаунт, отклоняется.
6. Driver, logist и dispatcher получают `403` на все admin endpoints.
7. `role=admin` нельзя передать в list filter, create или update; admin не
   возвращается поиском и карточкой worker.
8. Временный пароль показывается только при create/reset и не содержится в audit.
9. Token смены пароля одноразовый и короткоживущий; access/refresh tokens не
   выдаются до успешной смены.
10. Refresh rotation: старый refresh token не работает; повторное использование
    обрабатывается безопасно.
11. Reset password, deactivate, смена role и security-sensitive изменение телефона
    отзывают нужные sessions.
12. `Idempotency-Key`, `VERSION_CONFLICT`, audit и транзакционность проверены для
    create, update, reset, activate, deactivate и complete-profile.

## 7. Что передать frontend после выполнения

1. Стабильный staging URL.
2. Ссылку на `GET /openapi.json` из того же deploy/commit.
3. Backend commit hash или PR.
4. Список migrations.
5. Команды unit, integration, API/e2e, migration, lint, typecheck и build тестов
   вместе с фактическими результатами.
6. Тестовые учётные записи или безопасный способ их создать:
   - незавершённый bootstrap admin;
   - завершивший onboarding admin;
   - active/inactive worker;
   - driver, logist, dispatcher;
   - worker с временным паролем;
   - истёкший или отозванный password-change token;
   - short-lived/revocable refresh session.
7. Seed-данные для проверки admin overview, worker activity, active shift,
   свободного и ремонтного автомобиля.

## 8. Definition of Done

Mobile frontend может начать реальное подключение Auth и админ-зоны только после
одновременного выполнения условий:

- реализованы `profileCompleted` и `POST /api/v1/me/complete-profile`;
- bootstrap login admin отключается атомарно при завершении профиля;
- `/me` полностью позволяет определить следующий экран;
- phone-only правила login реализованы и документированы;
- worker DTO исправлены, а phone обязателен;
- незавершённый admin изолирован от business API server-side guard;
- admin исключён из Worker API;
- опубликован рабочий `openapi.json`;
- backend integration/API tests проходят;
- staging содержит согласованные test accounts и seed data.

После этого frontend подключает небольшими этапами:

```text
1. Auth + onboarding admin
2. Read-only список и карточка работников
3. Create / edit worker
4. Reset / activate / deactivate / sessions
5. Admin Overview
```
