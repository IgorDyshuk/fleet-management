# Project Fleet — финальные доработки backend перед HTTP-интеграцией mobile

**Дата:** 23 июля 2026 года  
**Приоритет:** P0 для начала подключения Auth и мобильной админ-зоны

## Что уже проверено

В staging уже опубликованы и корректно описаны в `GET /openapi.json`:

- `POST /api/v1/me/complete-profile`;
- `profileCompleted`, `firstName`, `lastName` в `User` и `GET /api/v1/me`;
- `device` в `POST /api/v1/auth/complete-first-login`;
- phone-only worker DTO: обязательный `phone`, `firstName`, `lastName`, роли без `admin`;
- `Idempotency-Key` для complete-profile и команд Worker API;
- `expectedVersion` для update/activate/deactivate;
- ответы с временным паролем при create/reset;
- error envelope с `requestId` и `Cache-Control: no-store` для login.

## Что нужно доделать или передать frontend

### 1. Исправить OpenAPI `servers`

Сейчас в `GET /openapi.json` указан только:

```text
http://localhost:4000/api/v1
```

Добавить актуальный staging URL:

```text
https://696d-217-174-50-68.ngrok-free.app
```

или другой постоянный staging URL. Это важно для генераторов клиентов и проверки контракта.

### 2. Исправить описание чувствительных полей ответа

В response-схемах `passwordChangeToken` и `temporaryPassword` сейчас помечены как `writeOnly`.

Это семантически неверно: данные должны быть доступны frontend в ответе login/create/reset, а часть генераторов клиентов может исключить `writeOnly`-поля из response-типов.

Нужно:

- убрать `writeOnly` у полей, которые backend реально возвращает;
- не добавлять реальные пароли и токены в Swagger examples;
- оставить `Cache-Control: no-store` на login, complete-first-login, create worker и reset password.

### 3. Передать доказательство server-side правил

Swagger показывает форму API, но не доказывает бизнес-правила. Нужны результаты integration/API tests или короткий отчёт с командами и статусом прохождения для сценариев:

1. Новый admin: bootstrap login → смена временного пароля → `/me.profileCompleted=false` → complete-profile → `/me.profileCompleted=true`.
2. После complete-profile старый bootstrap login возвращает `401 INVALID_CREDENTIALS`, вход admin по телефону работает.
3. Незавершённый admin получает `403 PROFILE_COMPLETION_REQUIRED` на `/users`, `/admin/overview`, orders, shifts, vehicles и audit.
4. Driver, logist и dispatcher получают `403` на Worker API и `/admin/overview`.
5. Admin отсутствует в worker list/search/detail; `role=admin` нельзя передать в create, update и list filter.
6. Нельзя создать worker без phone; phone нормализуется и повтор телефона, включая inactive user, отклоняется.
7. Повтор команды с тем же `Idempotency-Key` не создаёт второй объект; конфликт версии возвращает `409 VERSION_CONFLICT` и `details.currentVersion`.
8. Reset password, deactivate, смена роли и security-sensitive смена телефона отзывают нужные sessions и password-change tokens.

### 4. Передать staging test data

Нужны учётные записи или безопасный способ их создать:

- незавершённый bootstrap admin: служебный login + временный пароль;
- завершивший onboarding admin: номер телефона + постоянный пароль;
- driver, logist, dispatcher;
- worker с временным паролем;
- inactive worker;
- данные для worker list, activity и admin overview.

Пароли можно передать отдельно в личном сообщении. В Swagger, git и audit они не должны попадать.

## Результат после выполнения

После этих пунктов frontend сможет начать реальную HTTP-интеграцию в таком порядке:

1. Auth, refresh/logout, первый вход и completion профиля admin.
2. Read-only Worker API: список, карточка и activity.
3. Create/edit/reset/activate/deactivate/sessions.
4. Отдельно — Driver API и его сценарии.

Важно: mobile frontend ещё должен реализовать HTTP-адаптеры для `complete-profile`, `logout-all`, Worker API и Driver API. Это уже frontend-работа, а не новый блокер backend-контракта.
