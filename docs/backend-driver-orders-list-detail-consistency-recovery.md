# Backend: согласовать водительские list/detail заказы и восстановить активную смену

**Приоритет:** P0 — водитель не видит активный заказ, не может продолжить работу и корректно выйти
**Дата:** 1 сентября 2026
**Область:** `GET /orders`, `GET /orders/{id}`, `DriverTrip`, активная смена и logout с сохранением смены

Связанные контракты:

- [восстановление DriverTrip после повторного входа](./backend-driver-trip-relogin-recovery.md);
- [общая read-проекция DriverTrip](./backend-driver-trip-read-projection.md);
- [команды водительского рейса](./backend-driver-trip-command-contract.md).

## 1. Итог диагностики

Текущая ошибка вызвана не запуском новой смены и не первичной загрузкой списка бортов. На backend уже существует активная смена водителя, но восстановление рабочего экрана обрывается при чтении заказов.

Подтверждённая последовательность запросов в журнале iOS Simulator:

1. приложение параллельно выполняет четыре базовых bootstrap-запроса;
2. все четыре запроса получают `HTTP 200`;
3. после этого приложение выполняет `GET /api/v1/orders`;
4. список также получает `HTTP 200`, размер ответа около 130 КБ;
5. список содержит несколько заказов текущего борта без заполненного `driverTrip`;
6. compatibility-логика mobile запрашивает detail для каждого такого заказа;
7. около 14 последовательных `GET /api/v1/orders/{orderId}` получают `HTTP 403`;
8. один отклонённый detail-запрос отменяет сборку всего водительского snapshot;
9. UI остаётся с пустым локальным состоянием: не показывает активную смену, борт и заказы;
10. polling повторяет тот же цикл каждые две секунды, что дополнительно приводит к rate limit.

Сообщение backend, показанное пользователю:

```text
Заказ недоступен водителю
```

Наиболее вероятный код ответа:

```text
403 ORDER_NOT_ASSIGNED_TO_DRIVER
```

Backend-разработчику нужно подтвердить фактический `error.code` по server log/request ID, но HTTP-статус и место сбоя уже локализованы: detail-проекция заказов после успешного водительского list-запроса.

## 2. Почему экран ошибочно предлагает начать смену

Mobile не считает, что сервер действительно завершил смену. Приложение применяет состояние только после успешного завершения всей операции:

```text
/me
/vehicles
/shifts/current
/shifts/my/last-completed
        ↓
если currentShift != null → /orders
        ↓
если у видимого заказа нет driverTrip → /orders/{id}
        ↓
единый DriverBootstrapState
```

Если любой detail-запрос возвращает `403`, новый snapshot не применяется. Поэтому локально одновременно исчезают:

- активная смена;
- текущий борт;
- активный заказ;
- доступные борта для корректного отображения стартового экрана.

Экран **«Початок робочого дня»** в этом случае является ложным fallback-состоянием UI. Создавать вторую смену не нужно: backend уже считает предыдущую смену активной.

## 3. Почему пользователь не может выйти

Из-за неполного snapshot приложение не знает ID активной смены и не может показать нормальный сценарий:

```text
POST /api/v1/auth/logout
{
  "activeShiftHandling": "preserve",
  "expectedActiveShiftId": "active-shift-uuid"
}
```

Вместо него простой выход отправляет:

```json
{
  "activeShiftHandling": "none"
}
```

Backend корректно видит реальную активную смену/активный заказ и отклоняет такой logout. Поэтому пользователь оказывается в замкнутом состоянии:

```text
backend: active shift + active order exist
mobile: snapshot failed, so active shift + order are invisible
logout none: backend rejects
logout preserve: mobile cannot provide expectedActiveShiftId
```

Основное исправление — восстановить согласованную проекцию заказов. После этого mobile снова увидит активную смену и предложит предусмотренный выход без завершения смены. Дополнительно backend обязан гарантировать, что logout с `activeShiftHandling=preserve` разрешён при активном заказе: он отзывает только сессию и не меняет смену, назначение или рейс.

## 4. Нарушенные серверные инварианты

### 4.1. List/detail visibility parity

Если заказ возвращён водителю в:

```text
GET /api/v1/orders
```

то тот же actor обязан иметь право прочитать его через:

```text
GET /api/v1/orders/{orderId}
```

при неизменившемся состоянии данных.

Недопустимо:

```text
GET /orders       → 200, order присутствует
GET /orders/{id}  → 403 «Заказ недоступен водителю»
```

List и detail должны использовать один общий role-safe visibility predicate/Policy. Нельзя собирать список по борту, а detail проверять только по устаревшему `driverId`, постоянному закреплению водителя или другой связи.

### 4.2. DriverTrip projection completeness

Для каждого commandable заказа текущего водителя list сразу должен возвращать:

```json
{
  "id": "order-uuid",
  "activeAssignment": {
    "id": "assignment-uuid",
    "vehicleId": "vehicle-uuid"
  },
  "driverTrip": {
    "id": "driver-trip-uuid",
    "version": 9,
    "status": "departed_to_pickup"
  }
}
```

Mobile не должен выполнять N дополнительных detail-запросов для восстановления identity. Detail обязан вернуть те же `driverTrip.id`, `driverTrip.version` и `driverTrip.status`, но list уже должен быть достаточен для показа и выполнения рейса.

### 4.3. Board-first ownership

Водитель получает заказ через фактическую активную смену борта:

```text
Bearer actor
  → active Shift.driverId
  → active Shift.vehicleId
  → active Assignment.vehicleId
  → DriverTrip.assignmentId / shiftId / driverId
```

Проверка не должна опираться только на:

- исторический `vehicle.assignedDriverId`;
- `user.lastVehicleId`;
- водителя прошлой завершённой смены;
- отдельный `DriverTrip.driverId`, если его связь не была исправлена миграцией;
- прямое назначение заказа на пользователя вместо активного борта и смены.

## 5. Обязательный контракт `GET /orders` для driver

Для роли `driver` сервер сначала получает активную смену actor.

Если смены нет:

```http
HTTP/1.1 200 OK
```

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

Если смена есть, список содержит только:

- незавершённые назначения на `activeShift.vehicleId`;
- pending urgent рейс этого борта;
- принятый или выполняемый рейс этого борта;
- будущие плановые рейсы, относящиеся к этому борту и доступные текущей смене;
- при необходимости — завершённые рейсы именно текущей смены, но без сохранения ложного `activeAssignment`.

Список не должен возвращать:

- заказы других бортов;
- назначения прошлых смен;
- закрытые/отменённые назначения как `activeAssignment`;
- весь список заказов организации с последующей клиентской фильтрацией;
- дубликаты одного заказа из-за нескольких assignment/DriverTrip join-строк.

Размер текущего ответа около 130 КБ для одного водительского bootstrap выглядит подозрительно и должен быть проверен: запрос, вероятно, возвращает слишком широкую выборку либо повторяющиеся/stale назначения.

## 6. Обязательный контракт `GET /orders/{id}` для driver

Detail должен применять тот же predicate, что list:

```text
activeShift.driverId = actor.id
activeAssignment.vehicleId = activeShift.vehicleId
order.id = requestedOrderId
assignment находится в допустимом для водителя состоянии
```

Результат:

| Ситуация | Ответ |
| --- | --- |
| Заказ присутствует в водительском list и состояние не изменилось | `200` с тем же `driverTrip` |
| Заказ только что снят логистом/завершён другим процессом | Role-safe `404` либо согласованный terminal snapshot |
| Заказ другого борта/водителя | `404 ORDER_NOT_FOUND`, без утечки существования |
| Actor неактивен или имеет другую роль | `403` |

`ORDER_NOT_ASSIGNED_TO_DRIVER` нельзя возвращать для заказа, который тот же сервер только что отдал actor в list при неизменившейся версии.

## 7. Проверить и исправить данные текущего водителя

Для проблемного аккаунта backend-разработчик должен одной диагностической выборкой вывести без персональных данных:

```text
actorUserId
activeShift.id
activeShift.driverId
activeShift.vehicleId
activeShift.status
active assignment ids on vehicle
order ids / public numbers
assignment.status
DriverTrip.id
DriverTrip.driverId
DriverTrip.shiftId
DriverTrip.assignmentId
DriverTrip.status
DriverTrip.version
```

Для каждого активного заказа должны выполняться равенства:

```text
activeShift.driverId == actorUserId
activeAssignment.vehicleId == activeShift.vehicleId
driverTrip.driverId == actorUserId
driverTrip.shiftId == activeShift.id
driverTrip.assignmentId == activeAssignment.id
```

Нужно отдельно найти:

- несколько незакрытых assignment одного заказа;
- assignment со статусом active/confirmed после фактического завершения;
- `DriverTrip`, созданный для старой смены, но присоединённый к новому list;
- `DriverTrip` с правильным assignment, но неправильным `driverId` или `shiftId`;
- активный order, для которого list возвращает `driverTrip: null`;
- несколько активных DriverTrip на один assignment.

Исправление выполняется идемпотентной транзакцией/repair-job. Нельзя удалять историю или создавать новый рейс на каждый GET.

## 8. Logout при активном рейсе

Live OpenAPI уже объявляет:

```text
activeShiftHandling = none | preserve
```

Backend должен соблюдать следующую семантику:

### `preserve`

При корректном `expectedActiveShiftId`:

- разрешён даже при pending/accepted/in-progress заказе;
- отзывает текущую auth-session;
- сохраняет `Shift`, `Assignment`, `DriverTrip` и их версии;
- возвращает `200`:

```json
{
  "loggedOut": true,
  "activeShiftPreserved": true,
  "activeShiftId": "active-shift-uuid"
}
```

После повторного входа тот же рейс восстанавливается с тем же `driverTrip.id` и актуальной версией.

### `none`

Если активная смена существует, backend может вернуть предсказуемый конфликт, например:

```text
409 ACTIVE_SHIFT_HANDLING_REQUIRED
```

Но эта ошибка должна содержать безопасные details:

```json
{
  "activeShiftId": "active-shift-uuid",
  "allowedHandling": ["preserve"]
}
```

Она не должна маскироваться сообщением про недоступный заказ.

## 9. Что изменить в backend-коде

1. Найти controller/service/query для водительского `GET /orders`.
2. Ограничить выборку текущей активной сменой и бортом до materialization результата.
3. Удалить stale/closed assignment из `activeAssignment` projection.
4. Встроить `DriverTripSummary` непосредственно в list DTO для commandable заказов.
5. Вынести общий `canDriverReadOrder(actor, activeShift, order)` или общий query predicate для list и detail.
6. Перевести detail на тот же predicate; исключить проверку только по постоянному assigned driver.
7. Выполнить repair текущих assignment/DriverTrip связей.
8. Проверить `logout(preserve)`: активный рейс не должен его блокировать.
9. Добавить structured logging: endpoint, actor ID, shift ID, order ID, assignment ID, trip ID, visibility decision, response status и request ID.
10. Убедиться, что polling одного водителя больше не создаёт N detail-запросов и не приводит к `429`.

## 10. Обязательные интеграционные тесты

### 10.1. Текущий заблокированный сценарий

1. Создать активную смену водителя на борту.
2. Создать/назначить активный заказ на этот борт.
3. Перевести рейс минимум в `departed_to_pickup`.
4. Выполнить logout с `activeShiftHandling=preserve`.
5. Войти тем же водителем.
6. Проверить четыре bootstrap-запроса — все `200`.
7. Проверить `GET /orders` — `200`, только scoped заказы, активный заказ содержит полный `driverTrip`.
8. Проверить `GET /orders/{id}` — `200`, та же identity и версия.
9. Выполнить следующий `/driver/trips/{tripId}/transition` — успешно.

### 10.2. List/detail parity

Для каждого элемента водительского list автоматически вызвать detail и проверить:

```text
detail.status == 200
detail.id == list.id
detail.activeAssignment.id == list.activeAssignment.id
detail.driverTrip.id == list.driverTrip.id
detail.driverTrip.version == list.driverTrip.version
detail.driverTrip.status == list.driverTrip.status
```

### 10.3. Logout preserve

1. Иметь активную смену и выполняемый рейс.
2. Вызвать `/auth/logout` с `preserve` и правильным shift ID.
3. Получить `200`, сессия отозвана, доменные сущности не изменены.
4. Повторно войти и продолжить тот же рейс.

### 10.4. Scope и повреждённые данные

- чужой заказ не появляется в list и detail возвращает role-safe `404`;
- stale assignment прошлой смены не появляется как active;
- повреждённая чужая строка не ломает весь список;
- repair-job повторно запускается без дублей;
- list не возвращает организационный набор заказов водителю;
- один polling-cycle после исправления состоит из bootstrap + одного list-запроса, без серии detail `403`.

## 11. Критерии готовности

- [ ] Активная смена снова отображается после входа.
- [ ] Водитель видит активный заказ и может выполнить следующий переход.
- [ ] Любой заказ из водительского list доступен через detail при той же версии данных.
- [ ] Commandable заказ сразу содержит полный `driverTrip` в list.
- [ ] Нет серии detail-запросов с `403` после каждого polling-cycle.
- [ ] Logout с `preserve` работает при активном заказе.
- [ ] Повторный вход восстанавливает тот же Shift и DriverTrip.
- [ ] Старые/stale связи исправлены миграцией или repair-job.
- [ ] Сценарий проверен на том же HTTP staging, которым пользуется Simulator.
