# Backend: права логіста на водіїв і борти

Статус: контракт для HTTP-підключення mobile workspace логіста

Дата: 16 серпня 2026 року

## 1. Причина

У мобільному застосунку логіст відкриває водія або борт зі вкладки
`Ресурси`. Старі маршрути використовували admin API, тому сервер повертав
`403 ROLE_FORBIDDEN`, а екран показував помилку завантаження. Логістичний
маршрут і UI вже існують; backend має надати окремі role-safe read/command
правила.

Цей контракт не розширює права диспетчера або водія і не змінює admin API.

## 2. Водії

Дозволити ролі `logist` тільки для водіїв своєї організації:

```http
GET   /api/v1/logist/resources/drivers/{userId}
GET   /api/v1/logist/resources/drivers/{userId}/activity?limit=50
GET   /api/v1/logist/resources/drivers/{userId}/sessions
PATCH /api/v1/logist/resources/drivers/{userId}
POST  /api/v1/logist/resources/drivers/{userId}/activate
POST  /api/v1/logist/resources/drivers/{userId}/deactivate
POST  /api/v1/logist/resources/drivers/{userId}/reset-password
POST  /api/v1/logist/resources/drivers/{userId}/sessions/{sessionId}/revoke
POST  /api/v1/logist/resources/drivers/{userId}/sessions/revoke-all
```

Разрешённые действия логиста:

- просмотр профиля, текущей смены и истории действий;
- изменение имени, телефона и email;
- активация и деактивация аккаунта;
- выдача нового временного пароля;
- просмотр и отзыв одной или всех сессий.

Смена роли (`role`) запрещена логисту и остаётся admin-only. Нельзя через
driver projection создать пользователя, изменить организацию, выдать роль
`admin` или получить чужого пользователя.

Для команд `PATCH`, `activate`, `deactivate`, `reset-password` и revoke
требуются:

- `expectedVersion`, если команда изменяет worker;
- заголовок `Idempotency-Key`;
- транзакция изменения и audit event;
- отзыв сессий/password-change token там, где это предусмотрено auth-контрактом.

При корректном токене логиста и пользователе своей организации возвращать
`200`. Чужого или несуществующего пользователя скрывать через `404
USER_NOT_FOUND`; не раскрывать его существование через `403`.

## 3. Борт

Read-доступ логиста:

```http
GET /api/v1/vehicles/{vehicleId}
GET /api/v1/vehicles/{vehicleId}/shifts
GET /api/v1/vehicles/{vehicleId}/maintenance-history
GET /api/v1/audit?entityType=vehicle&entityId={vehicleId}
```

Разрешённые рабочие команды логиста:

```http
PUT    /api/v1/vehicles/{vehicleId}/assigned-driver
DELETE /api/v1/vehicles/{vehicleId}/assigned-driver
POST   /api/v1/vehicles/{vehicleId}/maintenance/start
POST   /api/v1/vehicles/{vehicleId}/maintenance/complete
```

Каждая команда требует `expectedVersion` в body и `Idempotency-Key` в header.
Сервер должен атомарно проверить организацию, состояние борта, активную смену,
водителя и допустимость перехода. Ответом должен быть актуальный `VehicleDto`
с новым `version`, `assignedDriver` и `activeShift`.

Логисту запрещены:

```http
PATCH  /api/v1/vehicles/{vehicleId}
POST   /api/v1/vehicles/{vehicleId}/activate
POST   /api/v1/vehicles/{vehicleId}/deactivate
DELETE /api/v1/vehicles/{vehicleId}
```

То есть логист может управлять назначением водителя и ремонтом, но не изменяет
реєстраційні дані, життєвий цикл або видалення борта.

## 4. Ответы и ошибки

Использовать общий `ErrorEnvelope` с `requestId` и стабильным `code`:

| Ситуация | HTTP | Code |
|---|---:|---|
| Нет/истёк токен | 401 | `UNAUTHORIZED` |
| Запрещённая операция | 403 | `ROLE_FORBIDDEN` |
| Чужой или отсутствующий ресурс | 404 | `USER_NOT_FOUND` / `VEHICLE_NOT_FOUND` |
| Устаревшая версия | 409 | `VERSION_CONFLICT` |
| Повторная команда с тем же ключом | исходный результат | идемпотентный replay |
| Нарушение состояния борта/смены | 409 или 422 | стабильный business code |
| Ошибка входных данных | 422 | `VALIDATION_ERROR` |

Ошибки не должны возвращать пароли, токены, permission claims или внутренние
секреты.

## 5. Audit и идемпотентность

Каждая успешная команда логиста создаёт audit event с actor `logist`, entity,
старым и новым значением, `requestId` и временем. Повторная доставка того же
`Idempotency-Key` не должна повторно менять состояние или создавать второй
audit event.

Команда со старым `expectedVersion` возвращает `409 VERSION_CONFLICT` с
текущей версией; клиент после этого перечитывает detail и не повторяет старую
мутацию автоматически.

## 6. Обязательные backend-тесты

1. Логист получает `200` на driver detail/activity/sessions своей организации.
2. Логист может изменить контактные данные, активировать/деактивировать и
   сбросить пароль водителя.
3. Логист не может менять роль пользователя и получать admin account.
4. Логист получает `200` на vehicle detail и три read-history endpoint.
5. Логист может назначить/снять водителя и начать/завершить ремонт.
6. Логист получает `403` на edit, activate/deactivate и delete vehicle.
7. Dispatcher и driver не получают логистические команды.
8. Проверяются organization scope, active shift, version conflict и
   idempotency replay.
9. Для каждой команды проверяется ровно один audit event.
10. Ответы не содержат секретов и внутренних permission claims.

После прохождения тестов передать frontend стабильный staging URL, OpenAPI
JSON/YAML, commit/PR backend и тестовый аккаунт логиста. Только после этого
включать HTTP-проверку на симуляторах.
