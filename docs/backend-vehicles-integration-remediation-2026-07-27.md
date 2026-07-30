# Backend Vehicles: доработка контракта для мобильной админки

## Статус

**Vehicles API пока нельзя подключать к `HttpAdminVehiclesService`.**

Документ составлен по актуальному Swagger staging API `Project Fleet Core API 1.0` от 27.07.2026. Исходный код backend, migrations и backend-тесты для аудита не предоставлялись, поэтому реализацию transaction, RBAC, optimistic concurrency и idempotency необходимо подтвердить исходным кодом и тестами после доработки.

Цель: привести backend-контракт Vehicles к утверждённой логике мобильной административной зоны Project Fleet. Frontend не должен выполнять скрытые преобразования старых полей и статусов.

## Главная причина доработки

Swagger сейчас описывает устаревшую модель:

```ts
{
  boardNumber: string;
  model: string;
  plateNumber: string;
  supportsStandard?: boolean;
  supportsXl?: boolean;
  operationalStatus: 'ready' | 'sanitation' | 'repair' | 'inactive';
  displayStatus: 'free' | 'offline' | 'busy' | ...;
}
```

Мобильная административная зона уже утверждена и использует другую модель:

```ts
type VehicleServiceClass = 'standard' | 'vip';

type VehicleStatus =
  | 'available'
  | 'in_use'
  | 'maintenance'
  | 'inactive';

type VehicleDto = {
  id: string;
  name: string;
  registrationNumber: string;
  serviceClass: VehicleServiceClass;
  status: VehicleStatus;
  isActive: boolean;
  assignedDriver: {
    id: string;
    fullName: string;
  } | null;
  activeShift: {
    id: string;
    startedAt: string;
  } | null;
  version: number;
  createdAt: string;
  updatedAt: string;
};
```

## Обязательная семантика

### Класс обслуживания

`serviceClass` — это класс обслуживания борта, а не его размер, вместимость или операционный статус.

Допустимы только:

- `standard` — обычный борт;
- `vip` — VIP-катафалк.

Правила:

- нельзя заменять старый `xl` на `vip` скрытой миграцией: это разные понятия;
- нельзя определять VIP по `name`, в том числе по названию `Cadillac Escalade`;
- нельзя использовать `status=vip`;
- нельзя использовать `isVip`, если используется `serviceClass`;
- `serviceClass` не создаёт и не завершает смену;
- `serviceClass` не влияет на доступность борта, цену, очередь заказов и права пользователей;
- правила сопоставления класса борта с типом заказа пока не утверждены и не должны реализовываться.

### Операционный статус

Допустимы только:

- `available` — активен, свободен, может быть использован для новой смены;
- `in_use` — у борта есть активная смена;
- `maintenance` — ремонт или обслуживание, новую смену начать нельзя;
- `inactive` — запись деактивирована.

Не должны существовать как значения нового публичного статуса:

- `ready`;
- `sanitation`;
- `repair`;
- `free`;
- `busy`;
- `on_shift`;
- `on_trip`;
- `working`;
- `vip`.

### Инварианты, которые должен защищать backend

1. `isActive=false` всегда означает `status=inactive`.
2. `activeShift !== null` всегда означает `status=in_use`.
3. `available`, `maintenance` и `inactive` не могут иметь `activeShift`.
4. На `maintenance` и `inactive` нельзя создать новую смену.
5. `assignedDriver` может существовать без активной смены.
6. Закрепление водителя само по себе не переводит борт в `in_use`.
7. Деактивация не снимает закреплённого водителя автоматически.
8. Активация переводит борт в `available`, сохраняет водителя и не создаёт смену.
9. Изменение `name`, `registrationNumber` и `serviceClass` не создаёт и не завершает смену.
10. VIP-борт может находиться в любом допустимом операционном статусе.

Эти правила должны быть проверены в application/domain layer и транзакции, а не только на frontend.

## P0 — блокирует любое HTTP-подключение Vehicles

### P0.1. Заменить публичный Vehicle DTO

Во всех ответах списка, detail и mutations должен возвращаться единый полный `VehicleDto` из начала документа.

Нужно убрать из нового публичного контракта Vehicles:

- `boardNumber`;
- `model` как обязательное поле;
- `plateNumber`;
- `supportsStandard`;
- `supportsXl`;
- `operationalStatus`;
- `displayStatus`.

`assignedDriver.id` должен быть тем же user/worker id, который принимает существующий Worker Detail API. Frontend не может искать водителя по имени.

### P0.2. Список и detail

Нужны:

```text
GET /api/v1/vehicles
GET /api/v1/vehicles/{id}
```

Требования:

- Bearer auth;
- доступ только разрешённым ролям, минимум admin для админской зоны;
- `GET /vehicles` возвращает `data: VehicleDto[]`;
- `GET /vehicles/{id}` возвращает `data: VehicleDto`;
- пустой список возвращается как `[]`, не как ошибка;
- при отсутствии борта — `404` + `VEHICLE_NOT_FOUND`;
- список должен иметь стабильный порядок;
- если добавляется pagination, `meta` должен содержать `nextCursor` и `hasMore`;
- backend-фильтр по `status` допустим, но не обязателен для небольшого автопарка. Если он есть, документировать точный query parameter и enum;
- response должен содержать `version`, `assignedDriver`, `activeShift`, `serviceClass`, `createdAt`, `updatedAt`.

### P0.3. Создание борта

```text
POST /api/v1/vehicles
Idempotency-Key: <unique key>
```

Request:

```ts
{
  name: string;
  registrationNumber: string;
  serviceClass: 'standard' | 'vip';
}
```

После успешного создания backend сам устанавливает:

```ts
{
  isActive: true,
  status: 'available',
  assignedDriver: null,
  activeShift: null,
  version: 1
}
```

Response: `201` и полный актуальный `VehicleDto`.

Обязательные проверки:

- `name` и `registrationNumber` не пустые после trim;
- нормализация номера до согласованного единого формата;
- номер уникален без учёта регистра и лишних пробелов;
- конкурентное создание одинакового номера не создаёт два борта;
- при дубликате возвращается `409` с code `VEHICLE_REGISTRATION_NUMBER_ALREADY_EXISTS`;
- повтор с тем же `Idempotency-Key` и тем же payload возвращает исходный успешный результат;
- повтор того же ключа с другим payload возвращает стабильный idempotency conflict;
- не возвращать raw database error.

### P0.4. Обычное редактирование борта

```text
PATCH /api/v1/vehicles/{id}
Idempotency-Key: <unique key>
```

Request:

```ts
{
  expectedVersion: number;
  name?: string;
  registrationNumber?: string;
  serviceClass?: 'standard' | 'vip';
}
```

Response: `200` и полный актуальный `VehicleDto`.

Запрещено принимать через обычный PATCH:

- `status`;
- `isActive`;
- `assignedDriver`;
- `activeShift`;
- `version`;
- `createdAt`;
- `updatedAt`.

Требования:

- `expectedVersion` проверяется атомарно в транзакции;
- успешная команда увеличивает `version` один раз;
- stale version возвращает `409` + `VERSION_CONFLICT`;
- response DTO является единственным источником нового состояния для frontend;
- frontend не должен вычислять `version + 1` сам.

### P0.5. Idempotency и typed errors

Для всех изменяющих Vehicle-команд обязательны:

- `Idempotency-Key` header;
- сохранение результата команды;
- защита от двойного business effect при повторе и параллельной доставке;
- стабильный `ErrorEnvelope`:

```ts
{
  error: {
    code: string;
    message: string;
    details: Record<string, unknown>;
    requestId: string;
  };
}
```

Swagger сейчас документирует `Idempotency-Key` только для `breakdown`. Его нужно добавить для create, update, assignment, maintenance, activate, deactivate и delete.

## P1 — блокирует уже реализованные действия админки

### P1.1. Закрепление и снятие водителя

Нужны две отдельные команды:

```text
PUT /api/v1/vehicles/{id}/assigned-driver
DELETE /api/v1/vehicles/{id}/assigned-driver
```

Допустимо использовать другой route, но контракт должен быть однозначным и отражён в OpenAPI.

Назначение request:

```ts
{
  driverId: string;
  expectedVersion: number;
}
```

Снятие request:

```ts
{
  expectedVersion: number;
}
```

Обе команды:

- требуют `Idempotency-Key`;
- возвращают полный `VehicleDto`;
- используют транзакцию и `expectedVersion`;
- возвращают `VERSION_CONFLICT` при устаревшей версии.

Правила:

- inactive-борт нельзя закреплять за водителем: `VEHICLE_INACTIVE`;
- при `activeShift !== null` нельзя менять закрепление: `VEHICLE_HAS_ACTIVE_SHIFT`;
- назначение не создаёт смену и не меняет status на `in_use`;
- снятие закрепления не завершает смену;
- закрепление одного водителя за несколькими бортами должно быть явно согласовано. До отдельного решения не нужно добавлять скрытый запрет.

### P1.2. Перевод в ремонт с причиной

Текущий endpoint `/vehicles/{id}/breakdown` недостаточен как админская команда: неизвестен его RBAC, у `comment` в Swagger указан неверный тип `object`, нет доказанного repair record и нет отдельного maintenance lifecycle.

Нужна атомарная команда, например:

```text
POST /api/v1/vehicles/{id}/maintenance/start
Idempotency-Key: <unique key>
```

Request:

```ts
{
  reasonCode: 'engine' | 'transmission' | 'tire' | 'electrical' | 'accident' | 'other';
  comment?: string;
  expectedVersion: number;
}
```

Для `reasonCode='other'` `comment` обязателен и является строкой.

Атомарное поведение:

1. Проверить Bearer auth и RBAC admin/logist согласно утверждённой политике.
2. Проверить существование и активность борта.
3. Проверить отсутствие `activeShift`.
4. Проверить `expectedVersion`.
5. Создать открытую запись ремонта с причиной.
6. Установить `status='maintenance'`.
7. Сохранить `assignedDriver`.
8. Увеличить version.
9. Вернуть актуальный полный `VehicleDto`.

Ошибки минимум:

- `VEHICLE_NOT_FOUND`;
- `VEHICLE_INACTIVE`;
- `VEHICLE_HAS_ACTIVE_SHIFT`;
- `VERSION_CONFLICT`;
- `VALIDATION_ERROR`.

### P1.3. Завершение ремонта

Нужна отдельная команда, например:

```text
POST /api/v1/vehicles/{id}/maintenance/complete
Idempotency-Key: <unique key>
```

Request:

```ts
{
  expectedVersion: number;
}
```

Атомарное поведение:

1. Проверить, что борт находится в `maintenance`.
2. Найти открытую запись ремонта.
3. Закрыть её: `completedAt` / `endedAt` ставит backend.
4. Установить `status='available'`.
5. Не снимать `assignedDriver`.
6. Не создавать и не завершать смену.
7. Увеличить version.
8. Вернуть полный `VehicleDto`.

Нельзя заменять эту операцию обычным `PATCH status=available`, иначе запись ремонта останется незакрытой.

### P1.4. Активация и деактивация

Нужны отдельные команды:

```text
POST /api/v1/vehicles/{id}/activate
POST /api/v1/vehicles/{id}/deactivate
Idempotency-Key: <unique key>
```

Request для каждой:

```ts
{
  expectedVersion: number;
}
```

Deactivate:

- запрещён при активной смене;
- сохраняет `assignedDriver`;
- устанавливает `isActive=false`, `status='inactive'`;
- не удаляет историю;
- возвращает полный `VehicleDto`.

Activate:

- доступен только для inactive-борта;
- устанавливает `isActive=true`, `status='available'`;
- сохраняет закреплённого водителя;
- не создаёт смену;
- возвращает полный `VehicleDto`.

### P1.5. Безопасное удаление

Нужна отдельная команда:

```text
DELETE /api/v1/vehicles/{id}
Idempotency-Key: <unique key>
```

Request body:

```ts
{
  expectedVersion: number;
}
```

Удаление разрешено только для ошибочно созданного и фактически неиспользованного борта.

Удаление блокируется, если:

- есть `activeShift`;
- есть `assignedDriver`;
- борт активен;
- есть история смен;
- есть история ремонтов.

Ожидаемые errors:

- `VEHICLE_HAS_ACTIVE_SHIFT`;
- `VEHICLE_HAS_ASSIGNED_DRIVER`;
- `VEHICLE_MUST_BE_INACTIVE_TO_DELETE`;
- `VEHICLE_HAS_HISTORY`;
- `VERSION_CONFLICT`.

Удаление не должно делать cascade-delete истории.

## P2 — необходимо для полного модуля

### История смен

```text
GET /api/v1/vehicles/{id}/shifts
```

Минимальный item:

```ts
{
  id: string;
  driver: { id: string; fullName: string };
  startedAt: string;
  endedAt: string | null;
  status: 'active' | 'completed' | 'force_ended';
}
```

История должна иметь стабильную сортировку от новых к старым и pagination при необходимости.

### История ремонтов

```text
GET /api/v1/vehicles/{id}/maintenance-history
```

Минимальный item:

```ts
{
  id: string;
  description: string;
  startedAt: string;
  completedAt: string | null;
  status: 'open' | 'completed';
}
```

Не нужно добавлять неподтверждённые поля стоимости, сервиса, исполнителя или фото.

## Shifts и Vehicles

При старте смены backend должен атомарно:

1. Проверить, что борт активен, `status='available'` и `activeShift=null`.
2. Создать смену.
3. Установить `activeShift`.
4. Установить `status='in_use'`.
5. Обновить версию борта.

При завершении смены:

1. Закрыть смену.
2. Очистить `activeShift`.
3. Вернуть `status='available'`, если не выполняется отдельная команда ремонта или деактивации.
4. Не менять `assignedDriver` автоматически.

Нужны тесты на конкурентный старт двух смен на одном борте и на запрет старта для `maintenance`/`inactive`.

## RBAC

Swagger показывает только Bearer authentication, но не фиксирует роли. Нужно документировать и проверить тестами матрицу ролей минимум для:

| Операция | Admin | Logist | Driver | Dispatcher |
|---|---:|---:|---:|---:|
| list/detail Vehicles | определить | определить | определить | определить |
| create/edit | да | определить | нет | нет |
| assign/remove driver | да | определить | нет | нет |
| start/complete maintenance | да | определить | только свой driver-flow | нет |
| activate/deactivate/delete | да | определить | нет | нет |
| shift/repair history | да | определить | только разрешённое | нет |

Реальные правила нужно проверять guards/policies и integration tests. Наличия middleware или записи `security: bearer` в Swagger недостаточно.

## Typed errors

Во всех errors должен использоваться общий `ErrorEnvelope`. Для Vehicles необходимо документировать в OpenAPI и покрыть тестами минимум такие коды:

| Code | HTTP | Когда возвращать |
|---|---:|---|
| `VEHICLE_NOT_FOUND` | 404 | Борт не существует |
| `VEHICLE_REGISTRATION_NUMBER_ALREADY_EXISTS` | 409 | Дублирующий номер |
| `VERSION_CONFLICT` | 409 | Устаревший `expectedVersion` |
| `VEHICLE_HAS_ACTIVE_SHIFT` | 409 или 422 | Команда запрещена активной сменой |
| `VEHICLE_HAS_ASSIGNED_DRIVER` | 409 или 422 | Нельзя удалить закреплённый борт |
| `VEHICLE_MUST_BE_INACTIVE_TO_DELETE` | 409 или 422 | Активный борт пытаются удалить |
| `VEHICLE_HAS_HISTORY` | 409 или 422 | Борт с историей пытаются удалить |
| `VEHICLE_INACTIVE` | 409 или 422 | Нельзя назначить/запустить смену/ремонт |
| `VEHICLE_IN_MAINTENANCE` | 409 или 422 | Нельзя начать смену |
| `VEHICLE_INVALID_STATUS_TRANSITION` | 409 или 422 | Недопустимый lifecycle переход |
| `DRIVER_NOT_FOUND` | 404 | Не существует водитель для закрепления |
| `VALIDATION_ERROR` | 400 или 422 | Некорректные поля или причина ремонта |

Точный статус для каждой бизнес-ошибки можно выбрать один раз, но он должен быть стабилен, документирован и покрыт тестами.

## Что нужно обновить в OpenAPI

Для каждого Vehicle endpoint нужно описать:

- Bearer auth и доступные роли;
- `Idempotency-Key`, если это command;
- path/query/body parameters;
- required и nullable поля;
- полный success response;
- все enums;
- `expectedVersion`;
- `409 VERSION_CONFLICT`;
- бизнес errors;
- примеры request/response без реальных персональных данных;
- `createdAt` и `updatedAt` в DTO.

Нельзя оставлять `comment` с `type: object`, если это текстовая причина. Должен быть `type: string`, nullable только если это допустимо для конкретной причины.

## Обязательные backend tests

До передачи API на frontend нужны реальные automated tests как минимум для:

1. create standard и vip Vehicle;
2. отсутствие автоматического VIP по названию `Cadillac Escalade`;
3. duplicate registration number, включая параллельный create;
4. list и detail с полным DTO;
5. update с актуальной и устаревшей version;
6. повтор mutation с тем же `Idempotency-Key`;
7. повтор того же ключа с другим payload;
8. assign/remove driver;
9. запрет смены закрепления при activeShift;
10. start maintenance с причиной;
11. обязательный comment для `other`;
12. complete maintenance и закрытие repair record;
13. запрет старта смены на maintenance/inactive;
14. activate/deactivate;
15. safe delete без cascade истории;
16. RBAC для admin/logist/driver/dispatcher;
17. transaction rollback при ошибке внутри command;
18. корректный response после каждой mutation.

## Definition of Done для передачи Vehicles на frontend

Backend готов к реализации `HttpAdminVehiclesService`, когда одновременно выполнены условия:

- OpenAPI использует `serviceClass: standard | vip`;
- DTO совпадает с `VehicleDto` из этого документа;
- статусы совпадают с `available | in_use | maintenance | inactive`;
- list/detail/create/update возвращают полный DTO;
- `assignedDriver` содержит корректный worker id;
- create/update/commands поддерживают `expectedVersion` и `Idempotency-Key`;
- есть стабильные typed errors;
- доступны assignment, maintenance, activate/deactivate и delete, если соответствующие UI-действия подключаются;
- repair lifecycle создаёт и закрывает историю атомарно;
- RBAC документирован и покрыт тестами;
- OpenAPI совпадает с фактической реализацией;
- есть безопасный staging-аккаунт для E2E-проверки без очистки общей базы.

До выполнения этих условий Vehicles должны оставаться в mock-режиме. Auth и Users можно продолжать использовать через HTTP независимо от Vehicles.
