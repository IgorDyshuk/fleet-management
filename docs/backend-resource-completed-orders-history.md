# Backend: история выполненных заказов борта и водителя

**Статус:** обязательный HTTP-контракт для mobile.
**Дата проверки текущего сервера:** 1 сентября 2026 года.
**Область:** `admin` и `logist` detail-экраны борта и водителя.

## 1. Цель

Mobile должен показывать на detail-странице:

- у борта — все заказы, которые этот борт фактически выполнил;
- у водителя — все заказы, которые этот водитель фактически выполнил;
- для каждой строки — номер заказа, фактическое время завершения, клиент,
  маршрут, а также второй ресурс: водитель для борта и борт для водителя.

Это **не** журнал текущих назначений и не расписание. В историю попадает
только заказ, который дошёл до `completed`, с неизменяемым snapshot факта
исполнения: кто выполнял, на каком борту, в какой смене и когда завершил.

## 2. Что есть на текущем сервере и чего не хватает

Проверен OpenAPI сервера
`https://backwater-overcook-paving.ngrok-free.dev/openapi.json`.

Сейчас существуют:

- `GET /api/v1/orders/{id}/history` — audit **одного** заказа;
- `GET /api/v1/vehicles/{id}/schedule` — текущие и будущие назначения;
- `GET /api/v1/vehicles/{id}/shifts` и `maintenance-history` — история смен
  и ремонта;
- `POST /api/v1/driver/trips/{tripId}/transition` и
  `POST /api/v1/orders/{id}/transition`, где заказ может перейти в
  `completed`.

В OpenAPI нет endpoint'ов вида «выполненные заказы данного борта/водителя».
В текущих `DispatcherOrder`, `LogistOrder` и `DriverOrder` также нет
immutable execution snapshot. Поэтому mobile не должен строить эту историю
клиентским join из текущего `assignedVehicle`, `activeShift` или assignment:
после закрытия смены, ремонта, переназначения или изменения данных борта эти
поля могут стать `null` либо указывать на новое состояние.

## 3. Новые read-endpoint'ы

Все ответы используют существующий envelope:

```json
{
  "data": [],
  "meta": {
    "requestId": "request-uuid",
    "nextCursor": null,
    "hasMore": false,
    "totalCount": 0
  }
}
```

### 3.1. История борта

```http
GET /api/v1/vehicles/{vehicleId}/completed-orders?cursor={opaqueCursor}&limit=50
```

Доступ: `admin`, `logist` своей организации, read-only.

### 3.2. История водителя для admin

```http
GET /api/v1/users/{driverId}/completed-orders?cursor={opaqueCursor}&limit=50
```

Доступ: `admin` своей организации. `driverId` обязан принадлежать worker с
ролью `driver`.

### 3.3. Role-safe история водителя для logist

```http
GET /api/v1/logist/resources/drivers/{driverId}/completed-orders?cursor={opaqueCursor}&limit=50
```

Доступ: `logist` своей организации. Этот путь соответствует существующей
mobile-архитектуре logist resources и не открывает логисту admin endpoint
`/api/v1/users/{id}`.

Для detail борта отдельный logist URL не нужен: новый
`/api/v1/vehicles/{id}/completed-orders` должен следовать уже существующему
read-доступу logist к борту своей организации.

### 3.4. Параметры и порядок

| Параметр | Правило |
| --- | --- |
| `cursor` | Необязательный opaque cursor предыдущей страницы. Не UUID ресурса и не offset. |
| `limit` | Необязательный, default `50`, минимум `1`, максимум `100`. |
| Порядок | `completedAt DESC`, затем `orderId DESC` как стабильный tie-breaker. |
| Состав | Только заказы с подтверждённым execution snapshot и финальным `status = completed`. |

В cursor нужно закодировать как минимум пару `(completedAt, orderId)` и scope
организации/ресурса. Нельзя позволять заменить ресурс или организацию курсором
от другого запроса.

## 4. DTO строки истории

Для всех трёх endpoint'ов используется одна schema
`CompletedResourceOrder`.

```ts
interface CompletedResourceDriverSnapshot {
  id: string;          // UUID worker с role=driver на момент выполнения
  fullName: string;    // snapshot, не текущее имя пользователя
}

interface CompletedResourceVehicleSnapshot {
  id: string;                 // UUID борта на момент выполнения
  name: string;               // отображаемое имя борта на тот момент
  registrationNumber: string; // нормализованный госномер на тот момент
}

interface CompletedResourceOrder {
  id: string;              // UUID заказа
  publicNumber: string;    // например PF-2026-001245
  completedAt: string;     // ISO 8601 UTC: фактическое завершение
  customerName: string | null;
  pickupAddress: string;
  destinationAddress: string;
  driver: CompletedResourceDriverSnapshot;
  vehicle: CompletedResourceVehicleSnapshot;
}
```

Пример:

```json
{
  "data": [
    {
      "id": "order-uuid",
      "publicNumber": "PF-2026-001245",
      "completedAt": "2026-09-01T13:25:00.000Z",
      "customerName": "Наталія Шевченко",
      "pickupAddress": "вул. Антоновича, 21",
      "destinationAddress": "Крематорій, вул. Байкова, 16",
      "driver": {
        "id": "driver-uuid",
        "fullName": "Олег Петренко"
      },
      "vehicle": {
        "id": "vehicle-uuid",
        "name": "Mercedes-Benz Sprinter",
        "registrationNumber": "AA 1020 ВК"
      }
    }
  ],
  "meta": {
    "requestId": "request-uuid",
    "nextCursor": null,
    "hasMore": false,
    "totalCount": 1
  }
}
```

### Обязательные правила DTO

1. `completedAt` — время успешного перехода в `completed`, а не
   `scheduledEndAt`, `updatedAt` последующего редактирования или время чтения.
2. `driver` и `vehicle` — snapshots на момент завершения, а не join к текущей
   смене, текущему закреплению или текущей карточке борта.
3. Переименование борта или пользователя, смена номера, деактивация,
   завершение смены и последующее закрепление другого водителя не меняют уже
   созданную строку истории.
4. Запись должна появляться ровно один раз в истории каждого из двух ресурсов.
5. Не включать финансовые поля, телефон клиента, вес, комментарии диспетчера,
   токены, audit/internal IDs назначения или permission claims.

### Обязательные правила pagination meta

`meta.totalCount` — точное общее количество выполненных заказов выбранного
ресурса во всём результате, а не размер текущей страницы. Оно обязательно на
каждой странице и не зависит от `limit`/`cursor`: при preview с `limit=3`
сервер может вернуть три строки, `hasMore: true` и, например,
`totalCount: 27`. Mobile использует это число в заголовке detail-экрана и не
вычитывает всю историю ради счётчика.

`operationType`, `serviceClass` и `priority` не нужны первому mobile UI. Их
можно добавить позднее как additive-поля, но не подменять ими обязательные
поля выше.

## 5. Серверная модель и snapshot

Нужна отдельная неизменяемая сущность, например `order_execution_snapshot`
или `order_completion`. Название таблицы не принципиально; обязательна
семантика one-to-one с заказом.

Минимальные persisted-поля:

```text
order_id                    UNIQUE, FK orders
organization_id             FK organizations
completed_at                timestamptz NOT NULL
completed_transition_id     UUID/идемпотентный идентификатор команды

driver_id                   UUID NOT NULL
driver_full_name_snapshot   text NOT NULL
shift_id                    UUID NOT NULL

vehicle_id                  UUID NOT NULL
vehicle_name_snapshot       text NOT NULL
vehicle_registration_snapshot text NOT NULL

created_at                  timestamptz NOT NULL
```

Рекомендуемые индексы:

```text
UNIQUE(order_id)
(organization_id, vehicle_id, completed_at DESC, order_id DESC)
(organization_id, driver_id, completed_at DESC, order_id DESC)
```

`driver_id`, `shift_id` и `vehicle_id` остаются техническими FK/ID для
фильтрации и аудита. Отображаемые `*_snapshot` поля сохраняются отдельно:
история должна переживать любое допустимое изменение текущих сущностей.

## 6. Когда и как создавать snapshot

Общий completion use case должен использоваться обоими путями:

```http
POST /api/v1/driver/trips/{tripId}/transition  { "targetStatus": "completed", ... }
POST /api/v1/orders/{orderId}/transition       { "targetStatus": "completed", ... }
```

Во второй команде `TransitionOrderDto` уже содержит `targetStatus`,
`occurredAt` и `expectedVersion`. Водительская команда должна применять те же
доменное правило и transaction boundary, а не иметь отдельную частичную
реализацию.

В одной database transaction сервер обязан:

1. Проверить Bearer actor, организацию, допустимость перехода, версию,
   Idempotency-Key и связь driver trip с заказом.
2. Заблокировать заказ, активное/финальное assignment, driver trip, смену и
   борт, из которых будет сформирован факт исполнения.
3. До очистки/закрытия текущих проекций определить **реального исполнителя**:
   driver trip → shift → driver и vehicle. Не использовать постоянное
   `assignedDriver` как замену водителя смены.
4. Провалидировать, что водитель, смена, борт и заказ принадлежат одной
   организации, а смена действительно обслуживала этот driver trip.
5. Создать `order_execution_snapshot` с `completedAt`, driver, shift и
   vehicle display snapshot.
6. Перевести заказ/driver trip/assignment в финальные статусы, увеличить
   версии, записать существующий `order.status_changed` audit и outbox-event.
7. Commit выполнить только после успешного создания snapshot и всех текущих
   completion side effects.

Если шаги 1–6 не могут быть выполнены согласованно, transaction откатывается.
Нельзя сохранить заказ `completed` без execution snapshot для нового заказа.

### Время выполнения

`completedAt` равно принятому сервером `occurredAt` команды завершения после
валидации бизнес-правил. Сервер также сохраняет техническое `createdAt` для
аудита. Не разрешать клиенту перезаписывать `completedAt` повторной командой;
значения из будущего и недопустимый сдвиг времени должны быть отклонены
существующей validation policy.

### Идемпотентность и гонки

- Повтор с тем же `Idempotency-Key` возвращает исходный completion result и
  не создаёт второй snapshot, audit record или outbox event.
- Конфликт версий или параллельный переход не создаёт snapshot.
- `UNIQUE(order_id)` — последняя защита от двойной записи при гонке.
- После snapshot ни одна корректирующая команда не вправе менять его поля.
  Для бизнес-коррекции нужна отдельная audited-операция, если она будет
  согласована позднее.

## 7. Read-реализация

Endpoint истории должен читать `order_execution_snapshot` как источник связи
ресурса с заказом и join'ить только данные самого заказа, нужные для карточки
маршрута. Не строить выборку по:

- текущему `orders.assigned_vehicle_id`;
- текущей активной смене;
- текущему `vehicles.assigned_driver_id`;
- последней смене водителя;
- `GET /vehicles/{id}/schedule`;
- audit `GET /orders/{id}/history`.

Псевдо-SQL для истории борта:

```text
SELECT snapshot.*, order.public_number, order.customer_name,
       order.pickup_address, order.destination_address
FROM order_execution_snapshot AS snapshot
JOIN orders AS order ON order.id = snapshot.order_id
WHERE snapshot.organization_id = actor.organization_id
  AND snapshot.vehicle_id = :vehicleId
  AND order.status = 'completed'
  AND (snapshot.completed_at, snapshot.order_id) < :cursorPair
ORDER BY snapshot.completed_at DESC, snapshot.order_id DESC
LIMIT :limitPlusOne;
```

Для истории водителя используется тот же запрос с `snapshot.driver_id`.
Сервер обязан проверять resource ownership/роль отдельно от результата
выборки: пустая история валидного ресурса — `200` с `data: []`, а не `404`.

## 8. RBAC и изоляция организаций

| Endpoint | admin | logist | dispatcher | driver |
| --- | ---:|---:|---:|---:|
| `GET /vehicles/{id}/completed-orders` | 200, свой борт | 200, свой борт | 403 | 403 |
| `GET /users/{driverId}/completed-orders` | 200, свой driver | 403 | 403 | 403 |
| `GET /logist/resources/drivers/{driverId}/completed-orders` | 403 | 200, свой driver | 403 | 403 |

Для чужой организации, отсутствующего ID и не-driver пользователя на
logist-роуте вернуть одинаковый `404` (`VEHICLE_NOT_FOUND` или
`USER_NOT_FOUND`) без утечки существования сущности. Не добавлять новые права
на редактирование ресурсов или заказов.

Dispatcher сейчас не имеет resource-detail flow в mobile; эта задача не
создаёт ему отдельные resource history endpoint'ы. Его существующий
`GET /orders/{id}/history` остаётся audit одного заказа.

## 9. Ошибки

Использовать существующий `ErrorEnvelope`:

| Ситуация | HTTP | Code |
| --- | ---:| --- |
| Нет/истёк Bearer token | 401 | `UNAUTHORIZED` |
| Роль не имеет доступа | 403 | `ROLE_FORBIDDEN` |
| Борт отсутствует/чужой | 404 | `VEHICLE_NOT_FOUND` |
| Водитель отсутствует, чужой или другой role | 404 | `USER_NOT_FOUND` |
| Некорректные `cursor` или `limit` | 422 | `INVALID_QUERY` |
| Нарушен execution invariant нового completion | 409 или 422 по текущей transition policy | существующий стабильный code |
| Внутренняя ошибка | 500 | `INTERNAL_ERROR` |

Не возвращать `200` с подставленным текущим водителем/бортом, если старый
completed заказ не удаётся достоверно связать с исполнением.

## 10. Старые завершённые заказы и rollout

До включения строгого правила уже могут существовать `completed` заказы без
execution snapshot. Нужен migration/backfill:

1. Найти completed orders без `order_execution_snapshot`.
2. Восстановить исполнителя только из детерминированных исторических связей:
   завершённого driver trip, финального assignment, смены и борта.
3. Сохранить тот же snapshot-формат, не используя текущего закреплённого
   водителя или текущую карточку борта.
4. Если точную пару восстановить нельзя, не фабриковать имя. Зафиксировать
   техническое исключение для data-repair и не включать такую запись в новый
   ресурсный history endpoint до ручной корректировки.
5. После backfill добавить мониторинг: новый заказ в `completed` без snapshot
   является invariant violation.

Migration должна быть идемпотентной: повторный запуск не меняет уже
заполненные snapshots и не создаёт второй history row.

## 11. Изменение OpenAPI

1. Добавить schemas `CompletedResourceDriverSnapshot`,
   `CompletedResourceVehicleSnapshot`, `CompletedResourceOrder` и
   paginated meta.
2. Добавить три endpoint'а из раздела 3, Bearer security, query parameters,
   `x-roles` и `ErrorEnvelope`.
3. Пометить `driver`, `vehicle`, `completedAt`, адреса и `publicNumber` как
   required в ответе новых endpoint'ов.
4. Выложить migration, backend implementation и OpenAPI одновременно.
5. Не менять существующий URL `/api/v1/orders/{id}/history`: это другой
   audit-контракт.

## 12. Обязательные backend integration/API-тесты

### Создание snapshot

1. Водитель завершает рейс через `/driver/trips/{tripId}/transition`:
   создаётся ровно один snapshot с правильными order, driver, shift, vehicle
   и `completedAt`.
2. Разрешённый logist/admin completion через `/orders/{id}/transition` создаёт
   эквивалентный snapshot из фактического trip/shift, а не из постоянного
   закрепления водителя.
3. Повтор completion с тем же Idempotency-Key не создаёт второй snapshot,
   audit record и outbox message.
4. `VERSION_CONFLICT`, недопустимый transition или отсутствие связанной
   смены/борта полностью откатывают completion; заказа `completed` без
   snapshot не остаётся.

### Чтение

5. История борта возвращает completed orders этого борта в порядке
   `completedAt DESC` и не возвращает заказы другого борта.
6. История водителя возвращает completed orders именно этого driver и не
   включает заказы водителя, который позднее занял тот же борт.
7. Один завершённый заказ появляется у обоих своих ресурсов с одинаковыми
   `id`, `publicNumber`, `completedAt`, route и matching snapshots.
8. Пустая история существующего борта/водителя возвращает `200`, пустой
   `data`, `hasMore=false`.
9. Cursor не даёт дублей и пропусков при одинаковом `completedAt`.

### Неизменяемость и безопасность

10. После закрытия смены, назначения нового водителя, ремонта, переименования
    или смены номера борта history сохраняет исходные snapshot значения.
11. Деактивация или soft-delete ресурса не стирает уже доступную историю.
12. Ответ не содержит price/payment/company remainder, customer phone,
    dispatcher comment, tokens или внутренних permission claims.
13. Admin и logist своей организации получают одинаковые данные истории
    борта; logist получает driver history только по role-safe URL.
14. Cross-organization resource и не-driver ID не раскрывают данные и
    возвращают согласованный `404`; dispatcher/driver получают `403`.

## 13. Готовность для mobile

Backend готов к HTTP-подключению, когда:

1. все три endpoint'а опубликованы в staging OpenAPI;
2. completion всегда создаёт immutable execution snapshot;
3. backfill обработал либо явно изолировал legacy completed orders;
4. tests из раздела 12 проходят;
5. ручная проверка показывает новый completed заказ одновременно в истории
   его борта и водителя после refresh detail-экрана.

После этого mobile заменит `PendingResourceOrderHistoryService` на HTTP adapter
без client-side guessing или дополнительных join-запросов.
