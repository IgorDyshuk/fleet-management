# Project Fleet — доработка backend для подключения мобильной админ-зоны

**Дата:** 21 июля 2026 года  
**Получатель:** backend-разработчик  
**Статус:** обязательный список доработок перед подключением мобильной административной зоны к staging API

Связанные документы:

- [Общие требования к backend](./backend-requirements.md)
- [Первый этап: Auth, Driver и Admin](./backend-auth-driver-admin-first-stage.md)
- [Создание пользователей и первый вход](./user-provisioning-and-first-login.md)

## 1. Цель этого этапа

Нужно довести backend до состояния, в котором мобильное приложение сможет заменить
`MockAdminUsersService` на HTTP-адаптер без переписывания экранов и без обхода
бизнес-правил через прямой API-запрос.

В мобильном приложении уже есть следующие административные сценарии:

- вход и выход администратора;
- список работников, поиск по имени, телефону и email;
- фильтры: водитель, логист, диспетчер;
- карточка работника;
- создание работника и одноразовый показ временного пароля;
- редактирование ФИО, телефона и email;
- изменение роли;
- reset password;
- активация и деактивация;
- экран «Огляд» с метриками и событиями.

В этот этап **не входят** GPS, карты, поиск ближайшего автомобиля, Socket.IO,
push-уведомления и полноценное управление автомобилями.

## 2. Главный результат, который должен быть достигнут

После доработок должен работать сквозной сценарий:

```text
Администратор создаёт водителя
→ получает временный пароль один раз
→ водитель входит по телефону или email
→ обязательно меняет временный пароль
→ получает обычную auth-сессию
→ администратор видит водителя в списке и карточке
→ может отредактировать его, сбросить пароль, сменить роль или деактивировать
→ все действия защищены RBAC, аудитом, версиями и понятными error.code.
```

## 3. Порядок реализации

Работу нужно выполнять именно в таком порядке.

1. **P0: безопасность и OpenAPI-контракт.** Закрыть возможность работы с ролью
   `admin` через обычное API работников, исправить DTO, описать ошибки.
2. **P0: read model работников.** Закончить список и detail сотрудника, включая
   смену, system status и историю.
3. **P0: Admin Overview.** Добавить единый endpoint для главного экрана.
4. **P1: безопасные mutations.** Создание, PATCH, role change, reset,
   activate/deactivate с транзакциями и version conflict.
5. **P1: Auth-проверки.** Подтвердить тестами login/refresh/logout/first-login.
6. **P2: staging handoff.** Передать тестовые аккаунты, seed-данные, OpenAPI JSON
   и результаты тестов.

Пока не закрыт P0, frontend не переключается в `EXPO_PUBLIC_API_MODE=http`.

## 4. P0 — RBAC и абсолютное исключение admin из зоны «Люди»

### 4.1. Правило

Мобильная административная зона управляет **только работниками**:

```text
driver | logist | dispatcher
```

Роль `admin` не является управляемым работником. Её нельзя увидеть, найти,
создать, изменить, деактивировать, активировать или сбросить ей пароль через
обычные `/api/v1/users` endpoints.

Это должно проверяться backend-ом, а не скрытием строки на frontend.

### 4.2. Что нужно изменить

Для всех endpoints ниже обязателен guard `admin`:

```text
GET    /api/v1/users
POST   /api/v1/users
GET    /api/v1/users/:id
PATCH  /api/v1/users/:id
POST   /api/v1/users/:id/reset-password
POST   /api/v1/users/:id/activate
POST   /api/v1/users/:id/deactivate
GET    /api/v1/users/:id/sessions
POST   /api/v1/users/:id/sessions/:sessionId/revoke
POST   /api/v1/users/:id/sessions/revoke-all
GET    /api/v1/audit
GET    /api/v1/admin/overview
```

Дополнительно:

- обычный список всегда исключает `role=admin`;
- поиск не должен находить admin;
- параметр `role` в public contract может содержать только `driver`, `logist`,
  `dispatcher`; значение `admin` должно возвращать `422 INVALID_WORKER_ROLE`;
- `GET/PATCH/command /users/:adminId` должен возвращать `404 USER_NOT_FOUND`
  либо `403 USER_ROLE_FORBIDDEN` — один вариант нужно выбрать и применять везде;
- `POST /users` и `PATCH /users/:id` не должны принимать `role: admin`;
- создание admin разрешается только отдельной контролируемой bootstrap/migration
  процедурой, но не API мобильного приложения;
- нельзя деактивировать или лишить роли последнего активного администратора в
  отдельном системном механизме, если такой механизм существует.

### 4.3. Критерий готовности

Integration/API tests подтверждают:

- driver, logist и dispatcher получают `403` на каждом admin endpoint;
- `GET /users`, поиск и все worker-фильтры не возвращают admin;
- `GET /users?role=admin` возвращает `422`;
- попытка создать или назначить `admin` возвращает `403 USER_ROLE_FORBIDDEN`
  либо согласованный эквивалент;
- запрос к admin ID не раскрывает его персональные данные.

## 5. P0 — единый API-контракт

### 5.1. Success envelope

Все ответы используют единый формат:

```json
{
  "data": {},
  "meta": {
    "requestId": "uuid"
  }
}
```

Для cursor-списков:

```json
{
  "data": [],
  "meta": {
    "requestId": "uuid",
    "nextCursor": "uuid-or-null",
    "hasMore": false
  }
}
```

### 5.2. Error envelope

`ErrorEnvelope` в OpenAPI нельзя оставлять как `error: object`. Он должен быть
полностью типизирован:

```json
{
  "error": {
    "code": "VERSION_CONFLICT",
    "message": "Дані користувача вже змінилися",
    "requestId": "uuid",
    "details": {
      "currentVersion": 8
    }
  }
}
```

Требования:

- frontend ориентируется только на стабильный `error.code`, не на текст;
- `requestId` есть в каждой ошибке;
- `details` является объектом и может быть пустым;
- все endpoint документируют ответы `400`, `401`, `403`, `404`, `409`, `422`,
  `429`, `500`, `503`, когда они применимы.

Минимальные коды для этого этапа:

```text
INVALID_CREDENTIALS
USER_INACTIVE
PASSWORD_CHANGE_TOKEN_INVALID
PASSWORD_CHANGE_TOKEN_EXPIRED
SESSION_REVOKED
USER_NOT_FOUND
USER_PHONE_ALREADY_EXISTS
USER_EMAIL_ALREADY_EXISTS
INVALID_WORKER_ROLE
USER_ROLE_FORBIDDEN
USER_HAS_ACTIVE_SHIFT
USER_HAS_ASSIGNED_VEHICLE
USER_ALREADY_ACTIVE
USER_ALREADY_INACTIVE
VERSION_CONFLICT
VALIDATION_ERROR
```

Допускаются другие названия, если они стабильны, документированы и покрывают те же
сценарии.

### 5.3. OpenAPI

Нужно предоставить стабильный машиночитаемый endpoint, например:

```text
GET /openapi.json
```

или версионированный эквивалент. Swagger UI недостаточен, если спецификация
встроена только в JavaScript-страницу.

В OpenAPI должны быть:

- корректные `string | null` для phone/email;
- реальные enums;
- request и response schemas;
- nullable-поля;
- security scheme и security requirement;
- schema для `meta` каждого типа ответа;
- примеры без паролей, access token и refresh token;
- полный `ErrorEnvelope`.

## 6. P0 — пользователи: DTO и read model

### 6.1. Базовый worker

Для worker API нужен общий DTO:

```ts
type WorkerRole = 'driver' | 'logist' | 'dispatcher';

interface WorkerDto {
  id: string;
  fullName: string;
  role: WorkerRole;
  phone: string | null;
  email: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  accountStatus: 'active' | 'inactive' | 'password_change_required';
  systemStatus: 'offline' | 'online' | 'on_shift';
  version: number;
  createdAt: string;
  updatedAt: string;
}
```

`avatarUrl` в первый этап не требуется. Мобильное приложение покажет локальный
placeholder.

`accountStatus` и `systemStatus` могут вычисляться сервером, но их значения должны
быть определены и стабильны.

Правила `systemStatus`:

- `inactive` аккаунт не может быть `online` или `on_shift`;
- active shift имеет приоритет и возвращается как `on_shift`;
- `online` означает подтверждённое сервером наличие актуальной рабочей сессии /
  heartbeat по согласованному TTL;
- при отсутствии актуального сигнала возвращается `offline`;
- активация не делает пользователя online автоматически.

### 6.2. Список работников

```text
GET /api/v1/users
```

Поддержать query:

```text
search          string, optional
role            driver | logist | dispatcher, optional
isActive        boolean, optional
mustChangePassword boolean, optional
cursor          uuid, optional
limit           integer 1..100, default 50
```

Требования:

- `search` ищет по нормализованным fullName, phone и email;
- результаты сортируются стабильно: `fullName ASC, id ASC` либо другой явно
  документированный порядок;
- cursor соответствует выбранной сортировке;
- в ответе есть `nextCursor` и `hasMore`;
- admin никогда не попадает в данные.

### 6.3. Детальная карточка работника

Можно расширить существующий endpoint либо ввести отдельный read-model endpoint:

```text
GET /api/v1/users/:id
```

Ответ должен содержать `WorkerDto` и:

```json
{
  "activeShift": {
    "id": "uuid",
    "number": 42,
    "startedAt": "2026-07-21T08:00:00Z"
  },
  "activity": [
    {
      "id": "uuid",
      "type": "USER_CREATED",
      "description": "Пароль скинуто адміністратором",
      "occurredAt": "2026-07-21T10:00:00Z",
      "tone": "warning"
    }
  ]
}
```

`activeShift` может быть `null`. Список activity пагинируется отдельным cursor
либо ограничивается последними, например, 20 событиями с явным `hasMore`.

Вместо embedded activity допустим отдельный endpoint, но он должен иметь полный
типизированный контракт:

```text
GET /api/v1/users/:id/activity?cursor=&limit=
```

Текущий общий `GET /audit` можно сохранить для системного аудита, но пустой
`AuditLog` schema не подходит для мобильной карточки.

## 7. P1 — создание и редактирование работников

### 7.1. Создание

```text
POST /api/v1/users
Authorization: Bearer <admin-token>
Idempotency-Key: <uuid>
```

Запрос:

```json
{
  "fullName": "Іванов Олексій",
  "role": "driver",
  "phone": "+380671112451",
  "email": null
}
```

Требования:

- `fullName` после trim не пустой;
- `role` — только `driver`, `logist`, `dispatcher`;
- указан хотя бы один контакт;
- phone нормализуется к E.164;
- email trim + lowercase;
- уникальность phone и email действует и для деактивированных аккаунтов;
- неизвестные поля отклоняются по единой политике валидации;
- password от клиента не принимается;
- в одной транзакции создаются user, hash временного пароля и audit event;
- plaintext временного пароля не хранится в БД, логах, audit payload и telemetry;
- временный пароль возвращается только в этом ответе, только один раз;
- после создания: `isActive=true`, `mustChangePassword=true`, смены и автомобиля нет.

Успешный ответ `201`:

```json
{
  "data": {
    "user": { "id": "uuid", "role": "driver", "version": 1 },
    "initialCredentials": {
      "login": "+380671112451",
      "temporaryPassword": "one-time-plaintext",
      "expiresAt": "2026-07-28T10:00:00Z"
    }
  },
  "meta": { "requestId": "uuid" }
}
```

### 7.2. Редактирование данных и роли

Можно сохранить существующий endpoint:

```text
PATCH /api/v1/users/:id
Authorization: Bearer <admin-token>
Idempotency-Key: <uuid>
```

Запрос всегда содержит `expectedVersion`:

```json
{
  "fullName": "Іван Петренко",
  "phone": "+380671112451",
  "email": "ivan@example.com",
  "expectedVersion": 4
}
```

Для смены роли допускается тот же endpoint:

```json
{
  "role": "logist",
  "expectedVersion": 4
}
```

Нужно обеспечить:

- минимум один контакт остаётся заполненным;
- уникальность и нормализацию выполняет сервер;
- при несовпадении версии: `409 VERSION_CONFLICT` и `details.currentVersion`;
- при изменении phone/email отзыв всех рабочих сессий пользователя, но пароль не
  меняется;
- роль `admin` запрещена;
- смена роли при active shift или закреплённом рабочем автомобиле запрещена:
  `409 USER_HAS_ACTIVE_SHIFT` или `409 USER_HAS_ASSIGNED_VEHICLE`;
- при успешной смене роли сервер отзывает текущие auth-сессии пользователя;
- операция и audit event атомарны.

## 8. P1 — reset password, activate и deactivate

### 8.1. Reset password

```text
POST /api/v1/users/:id/reset-password
Authorization: Bearer <admin-token>
Idempotency-Key: <uuid>
```

Сервер в одной транзакции:

1. создаёт новый временный пароль;
2. заменяет password hash;
3. устанавливает `mustChangePassword=true`;
4. отзывает все access/refresh sessions и password-change tokens пользователя;
5. закрывает его realtime-сессии, если они уже есть;
6. создаёт audit event;
7. один раз возвращает plaintext временного пароля.

Ответ:

```json
{
  "data": {
    "userId": "uuid",
    "temporaryPassword": "one-time-plaintext",
    "expiresAt": "2026-07-28T10:00:00Z",
    "sessionsRevoked": 2
  },
  "meta": { "requestId": "uuid" }
}
```

Reset не завершает активную смену скрыто. После повторного входа водитель получает
её через `GET /shifts/current`.

### 8.2. Деактивация

```text
POST /api/v1/users/:id/deactivate
Authorization: Bearer <admin-token>
Idempotency-Key: <uuid>
```

Запрос:

```json
{ "expectedVersion": 4 }
```

Правила:

- не удалять пользователя физически;
- worker с активной сменой не деактивируется: `409 USER_HAS_ACTIVE_SHIFT`;
- сервер не завершает смену и не снимает автомобиль скрыто;
- успешная деактивация устанавливает `isActive=false`, отзывает все sessions и
  password-change tokens, обновляет version, пишет audit;
- повторная команда возвращает `409 USER_ALREADY_INACTIVE` либо согласованный
  идемпотентный result — поведение должно быть одинаковым и описанным;
- target admin недоступен через этот endpoint.

### 8.3. Активация

```text
POST /api/v1/users/:id/activate
Authorization: Bearer <admin-token>
Idempotency-Key: <uuid>
```

Запрос:

```json
{ "expectedVersion": 5 }
```

Правила:

- успешная активация устанавливает только `isActive=true`;
- не создаёт сессию, не делает пользователя online и не начинает смену;
- обновляет version и пишет audit;
- повторная команда имеет документированное поведение;
- target admin недоступен через этот endpoint.

## 9. P0 — Admin Overview

Нужен единый endpoint. Frontend не должен собирать этот экран из многих разных
неподтверждённых запросов.

```text
GET /api/v1/admin/overview
Authorization: Bearer <admin-token>
```

Минимальный ответ:

```json
{
  "data": {
    "calculatedAt": "2026-07-21T10:00:00Z",
    "metrics": {
      "driversOnShift": { "current": 12, "total": 18 },
      "availableVehicles": { "current": 7, "total": 12 },
      "activeOrders": { "current": 28 },
      "attentionItems": { "current": 3 }
    },
    "attentionEvents": [
      {
        "id": "uuid",
        "targetType": "vehicle",
        "targetId": "uuid",
        "severity": "danger",
        "badge": "Ремонт",
        "title": "Борт AA 8899 PP",
        "description": "Потрібен ремонт обладнання",
        "occurredAt": "2026-07-21T09:50:00Z"
      }
    ],
    "recentEvents": [
      {
        "id": "uuid",
        "type": "USER_CREATED",
        "title": "Новий користувач",
        "description": "Додано Ігор Мельник (Водій)",
        "occurredAt": "2026-07-21T09:45:00Z"
      }
    ]
  },
  "meta": { "requestId": "uuid" }
}
```

Требования:

- метрики рассчитываются сервером в одной согласованной read-модели;
- предусмотрены пустые массивы событий;
- events имеют cursor-пагинацию, если отдельный экран «Все события» будет
  подключаться в первом релизе;
- неизвестные для клиента типы событий не ломают ответ;
- endpoint доступен только admin.

## 10. Auth — что требуется подтвердить и дописать

Основные auth endpoints уже опубликованы. До frontend-подключения нужно подтвердить
их кодом и integration-тестами.

### Login

`POST /api/v1/auth/login` принимает единое поле `login`: phone или email.

- phone нормализуется так же, как при создании пользователя;
- email сравнивается в lowercase;
- неправильный логин/пароль даёт нейтральный `401 INVALID_CREDENTIALS`;
- неактивный пользователь получает согласованный `403 USER_INACTIVE`;
- при `mustChangePassword=true` не выдаются access/refresh tokens, а возвращается
  одноразовый `passwordChangeToken`;
- обычный вход возвращает `accessToken`, `refreshToken`, сроки жизни, `user` и
  зарегистрированное устройство.

### Первый вход

`POST /api/v1/auth/complete-first-login`:

- принимает `passwordChangeToken` и новый пароль;
- token одноразовый, короткоживущий и не является access token;
- в транзакции меняет hash, ставит `mustChangePassword=false`, инвалидирует
  временный пароль и выдаёт рабочую сессию;
- повторное использование token возвращает `401 PASSWORD_CHANGE_TOKEN_INVALID`;
- истёкший token — `401 PASSWORD_CHANGE_TOKEN_EXPIRED`;
- до успеха `/me` и рабочие endpoint недоступны.

### Refresh и logout

- refresh token rotation обязательна;
- старый refresh token после rotation нельзя использовать;
- reuse старого refresh token отзывает соответствующую token family;
- конкурентные refresh-запросы имеют предсказуемое поведение;
- logout отзывает текущую сессию;
- logout-all отзывает все сессии пользователя;
- после reset password, deactivate и смены role старые refresh tokens больше не
  работают.

## 11. База данных, транзакции и аудит

Нужно проверить миграции и ограничения БД:

- `users.phone` — nullable, уникальный normalised E.164;
- `users.email` — nullable, уникальный normalised lowercase email;
- DB-level check: `phone IS NOT NULL OR email IS NOT NULL`;
- `users.version` увеличивается при каждом изменении;
- password хранится только в hash;
- временный пароль и password-change token не пишутся в логи;
- уникальные ограничения выдерживают конкурентное создание;
- create/reset/update/activate/deactivate выполняются атомарно вместе с audit;
- audit фиксирует actor, action, target, время и безопасный payload;
- audit payload не содержит plaintext password, access token, refresh token,
  passwordChangeToken и полный старый/new password hash.

## 12. Обязательные backend-тесты

Перед передачей staging нужно запустить и приложить результаты unit, integration,
API, migration, typecheck, lint и build тестов проекта.

Минимальный набор integration/API tests:

### Auth

- login по phone и email;
- неверный пароль;
- неактивный пользователь;
- первый вход без обычных токенов;
- истёкший и повторно использованный password-change token;
- refresh rotation и reuse старого refresh token;
- logout/logout-all;
- reset password отзывает прошлые сессии.

### RBAC и admin exclusion

- worker получает `403` на admin endpoints;
- list/search/filter не возвращают admin;
- `role=admin` не раскрывает admin;
- create/PATCH с `role=admin` запрещены;
- прямой запрос к admin ID безопасно отклоняется.

### Users

- phone/email normalisation;
- минимум один контакт;
- дубликат phone/email, включая деактивированного пользователя;
- выдача temporary password только в create/reset response;
- version conflict;
- role change с active shift и назначенным автомобилем;
- deactivate с active shift;
- activate/deactivate идемпотентность;
- audit создаётся для каждой mutation.

### Overview и activity

- пустая база/отсутствие событий;
- корректный подсчёт метрик;
- admin-only доступ;
- типизированные события и пагинация.

## 13. Что передать frontend после завершения

1. Ссылку на стабильный staging URL.
2. Ссылку на `/openapi.json` или файл OpenAPI JSON/YAML из того же commit.
3. Backend commit hash или PR.
4. Список изменённых migrations.
5. Тестовые аккаунты: active admin, driver, logist, dispatcher, inactive worker,
   worker с `mustChangePassword`, worker с active shift.
6. Seed-данные: свободный автомобиль, автомобиль в ремонте, active order и
   attention event.
7. Команды для запуска backend-тестов и их фактический результат.
8. Короткое описание любых намеренных отклонений от этого документа.

## 14. Definition of Done

Backend готов к началу frontend-интеграции, только когда одновременно выполнены все
условия:

- P0-пункты закрыты;
- опубликован корректный OpenAPI JSON/YAML;
- все admin endpoints имеют server-side RBAC;
- admin исключён из worker-management API;
- DTO phone/email и error envelope типизированы;
- есть рабочие worker list, detail, activity и overview contracts;
- mutations защищены транзакциями, audit, idempotency и version conflict;
- backend-тесты проходят;
- staging содержит согласованные test accounts и seed data.

После этого frontend начнёт отдельными небольшими PR подключать: сначала Auth,
затем read-only «Люди», далее create/edit, затем admin actions и в конце Overview.
