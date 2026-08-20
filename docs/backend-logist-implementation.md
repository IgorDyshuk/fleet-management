# Backend: рабочее место логиста и назначение заказов на борты

Статус: целевая backend-спецификация

Последнее обновление: 11 августа 2026 года

Последнее изменение: добавлен обязательный серверный переход временной причины
`pickup_soon` в `pickup_overdue` после наступления `scheduledAt`. Переход должен
обновлять единую проекцию заказа, историю, версию и realtime-событие для
логиста, диспетчера и администратора. Управленческая проекция остаётся единой,
а финансовый план по-прежнему доступен только управленческим ролям.

Приоритет и совместное хранение нескольких активных причин подробно
зафиксированы в docs/backend-attention-reason-priority.md.

RBAC для вкладки `Ресурси` и detail-страниц водителя/борта дополнительно
зафиксирован в `docs/backend-logist-users-and-vehicles-permissions.md`.

Документ предназначен backend-разработчику. Он описывает серверную модель,
правила транзакций, REST-команды, водительские решения, realtime и критерии
готовности для подключения мобильного приложения.

## 1. Какие документы использовать вместе

Перед реализацией необходимо прочитать документы в таком порядке:

1. `docs/backend-logist-implementation.md` — backend-контракт и порядок работ;
2. `docs/backend-order-changed-reconciliation.md` — полный контракт критичных
   изменений заказа, накопления diff и возврата к исходным значениям;
3. `docs/backend-attention-reason-resolution.md` — обязательная серверная
   логика активных/закрытых причин внимания при новом назначении;
4. `docs/backend-attention-reason-priority.md` — operational rank причин,
   сортировка очереди, временная взаимоисключаемость и integration-тесты;
5. `docs/mobile-logist-workspace-architecture.md` — полный продуктовый поток,
   UX-правила и решения по ролям;
6. `docs/backend-dispatcher-mobile-orders-integration.md` — общий контракт
   заказа, создание, редактирование, история и финансовая видимость;
7. `docs/backend-dispatcher-mobile-orders-openapi-fixes.md` — ограничения
   текущего OpenAPI и обязательные исправления схем.
8. `docs/backend-driver-trip-command-contract.md` — точечный контракт
   водительских рейсов, `driverTrip.id/version`, допустимые переходы и запреты
   для срочного заказа.
9. `docs/backend-logist-drivers-read-projection.md` — role-safe read-контракт
   списка водителей для вкладки `Ресурси → Водії` без выдачи логисту admin
   user-mutations.
10. `docs/backend-logist-vehicle-detail-read-projection.md` — role-safe read-
    контракт детальной страницы борта и его истории для `Ресурси → Борти` без
    выдачи логисту административных команд.

Мобильная документация является источником продуктовых решений. Этот документ
является источником backend-реализации. Если они расходятся, нельзя молча
выбирать удобный вариант: конфликт нужно зафиксировать и согласовать.

## 2. Что уже готово на frontend

В mock-режиме мобильное приложение уже проверяет целевой сценарий:

- заказ принадлежит борту, а не постоянному водителю;
- текущий водитель вычисляется через активную смену борта;
- плановые и срочные назначения имеют разные правила доступности;
- назначение использует версию и idempotency key;
- водитель принимает, отклоняет или не подтверждает срочный заказ;
- заказ возвращается в очередь с одной актуальной причиной внимания;
- диспетчер, логист и администратор получают одну проекцию заказа через
  `OrdersStore`;
- экран ожидания, результат отказа и детали заказа готовы к REST/realtime.

В HTTP-режиме чтение списка, деталей и истории уже имеет адаптер. Команды
назначения и ожидания водителя пока намеренно возвращают
`ORDERS_HTTP_NOT_IMPLEMENTED`. Это не production-реализация и не endpoint,
который нужно имитировать на frontend.

Для демонстрации frontend в mock-режиме есть отдельный внутренний bridge,
который может симулировать подтверждение или отказ водителя. Он не является
публичным API и не меняет требования к backend-командам из этого документа.

## 3. Главный принцип: заказ закреплён за бортом

Цепочка владения:

```text
Order
  → VehicleAssignment(vehicleId)
  → Vehicle
  → ActiveShift
  → CurrentDriver
```

Обязательные правила:

- постоянный `driverId` в назначении заказа не хранится;
- назначение и переназначение принимают только `vehicleId`;
- активный водитель определяется запросом по активной смене этого борта;
- водитель видит заказ только при активной смене на назначенном борте;
- замена водителя на том же борту не требует переназначения заказа;
- следующий водитель того же борта видит будущий план после открытия смены;
- срочный заказ с ожидающим подтверждением не передаётся новому водителю
  автоматически;
- замена борта закрывает старое назначение и создаёт новое событие истории;
- каждое действие водителя сохраняет `driverId`, `shiftId`, `vehicleId` и время
  действия в аудите, но это не делает водителя владельцем заказа.

## 4. Доменные сущности

### 4.1. Order

Минимальные поля:

```ts
interface Order {
  id: string;
  publicNumber: string;
  status: 'waiting_logist' | 'assigned' | 'in_progress' | 'completed' | 'cancelled';
  priority: 'urgent' | 'planned';
  serviceClass: 'standard' | 'vip';
  scheduledAt: string;
  scheduledEndAt: string | null;
  operationTypeId: string;
  pickupAddress: string;
  destinationAddress: string;
  customerName: string | null;
  customerPhone: string | null;
  deceasedWeightKg: number | null;
  clientPriceMinor: number | null;
  dispatcherComment: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}
```

Новый заказ диспетчера сразу получает `waiting_logist` и `version = 1`.

`scheduledAt` — начало/время подачи, а `scheduledEndAt` — расчётное окончание,
которое появляется после сохранения условий назначения логистом. Mobile detail
показывает их одной строкой `Час виконання`: до назначения только начало, после
назначения — `начало — окончание`. При отказе, таймауте или снятии ожидающего
назначения сервер сохраняет оба значения, пока логист не задаст новый интервал.
Frontend-совместимость с `created` допускается только временно при чтении
старых данных.

### 4.2. VehicleAssignment

```ts
interface VehicleAssignment {
  id: string;
  orderId: string;
  vehicleId: string;
  status:
    | 'scheduled'
    | 'pending_driver'
    | 'confirmed'
    | 'superseded'
    | 'timed_out'
    | 'completed'
    | 'cancelled';
  confirmationExpiresAt: string | null;
  assignedAt: string;
  assignedBy: ActorSummary;
  plannedExecutorPaymentMinor: number | null;
}
```

`driverId` в этой сущности отсутствует намеренно.

### 4.3. ActiveShift

```ts
interface ActiveShift {
  id: string;
  vehicleId: string;
  driverId: string;
  startedAt: string;
  endedAt: string | null;
  status: 'active' | 'completed';
}
```

Инварианты:

- у борта не более одной активной смены;
- у водителя не более одной активной смены;
- активная смена связывает водителя с бортом только на период смены;
- обычное завершение смены сохраняет будущие плановые назначения;
- завершение смены с pending-срочным заказом требует отдельного правила
  возврата заказа логисту.

### 4.4. DriverTrip

```ts
interface DriverTrip {
  id: string;
  orderId: string;
  assignmentId: string;
  vehicleId: string;
  version: number;
  status: 'assigned' | 'pending_driver' | 'departed_to_pickup'
    | 'arrived_pickup' | 'departed_to_destination' | 'completed'
    | 'rejected' | 'reassignment';
  confirmationExpiresAt: string | null;
  rejectionReason: string | null;
  rejectionComment: string | null;
}
```

Рейс и назначение должны ссылаться на один `orderId` и один `assignmentId`.
Нельзя создавать отдельный несвязанный demo-рейс или второй активный рейс для
одного назначения.

В role-safe `GET /api/v1/orders` и `GET /api/v1/orders/{id}` для водителя
нужно возвращать `driverTrip: { id, version }` рядом с `activeAssignment`.
Это обязательно для команд `/api/v1/driver/trips/{tripId}/*`: `tripId` и
версия рейса нельзя подменять `orderId`, `assignmentId` или версией заказа.

### 4.5. AttentionReason

Расширенный общий документ с текстами, классификацией очереди, дедупликацией,
событиями и правилами для всех ролей: [`docs/logist-attention-reasons.md`](logist-attention-reasons.md).

```ts
type AttentionReasonCode =
  | 'pickup_overdue'
  | 'pickup_soon'
  | 'driver_rejected'
  | 'driver_confirmation_timeout'
  | 'resource_unavailable'
  | 'assignment_conflict'
  | 'order_changed'
  | 'manual_attention';

interface AttentionReason {
  id: string;
  orderId: string;
  code: AttentionReasonCode;
  source: 'dispatcher' | 'driver' | 'logist' | 'system';
  summary: string;
  details: Record<string, string | number | boolean | null> | null;
  detectedAt: string;
  resolvedAt: string | null;
  resolvedBy: ActorSummary | null;
}
```

В каждый момент у заказа должна быть одна актуальная причина отказа/потери
ресурса. При повторном отказе предыдущая активная причина этой группы
закрывается или заменяется; дублировать одинаковые карточки нельзя.

Frontend использует короткие операционные бейджи: `Подача минула`, `Скоро
подача`, `Водій відмовив`, `Без відповіді`, `Борт недоступний`, `Конфлікт
графіка`, `Зміни замовлення`, `Нове призначення`. Приоритет заказа не входит в
этот бейдж.

Для `driver_rejected` в `details` передаются `driverId`, `driverName`,
`driverRejectionReason`, необязательный `driverComment` и snapshot прошлого
ресурса: `vehicleId`, `vehicleBoardNumber`, `vehicleModel`,
`vehiclePlateNumber`. `driverId`, `driverName` и данные борта относятся к
конкретной попытке назначения и сохраняются после возврата заказа в
`waiting_logist`. Для `resource_unavailable` передаются причина
потери ресурса и, если применимо, `breakdownReason`. Клиенты не должны выводить
эти значения, разбирая текст `summary`.

#### 4.5.1. Серверная актуализация временных причин

`pickup_soon` и `pickup_overdue` — вычисляемые по времени операционные причины.
Источником истины является backend. Production-клиент не создаёт, не меняет и
не переименовывает такие причины локально.

Backend обязан запускать периодический worker/job, который находит заказы с
одной активной (то есть `resolvedAt = null`) причиной `pickup_soon` и проверяет
`scheduledAt` в UTC. Если `scheduledAt <= now`, worker выполняет переход:

1. в одной транзакции блокирует актуальную версию заказа и активную причину;
2. закрывает старую запись `pickup_soon`, заполняя `resolvedAt` и
   `resolvedBy = system`;
3. создаёт новую активную запись `pickup_overdue` с тем же `orderId` и
   `detectedAt = now`;
4. записывает в `details.overdueMinutes` фактическое количество полных минут
   просрочки и машинно-читаемый `scheduledAt`;
5. увеличивает `order.version`, обновляет `updatedAt` и сохраняет history/audit;
6. создаёт `order.updated` в transactional outbox.

Переход разрешён для активных рабочих статусов `waiting_logist`, `assigned` и
`in_progress`, если заказ не завершён и не отменён. Для `completed` и
`cancelled` worker не создаёт новую активную причину. Если заказ изменился
параллельно, применяется обычная optimistic locking/row lock защита: повторный
запуск worker не должен перезаписать более новую версию.

Повторный запуск, повторная доставка outbox или несколько worker-инстансов не
должны создавать две активные временные причины. Идемпотентность обеспечивается
блокировкой заказа и ограничением вида «не более одной активной причины
`pickup_overdue` на `orderId`» либо эквивалентной серверной проверкой.

После commit событие `order.updated` доставляется общей проекции `Order`. Не
нужно вводить отдельные события для логиста, диспетчера и администратора:
каждый клиент перечитывает заказ через REST и применяет только более новую
`version`. Допустима небольшая техническая задержка worker, но после неё ни в
одной управленческой карточке или детали не должно оставаться ложного
`Скоро подача`, если время подачи уже прошло.

Минимальный backend-тестовый контракт:

- до `scheduledAt` активная причина остаётся `pickup_soon`;
- после `scheduledAt` создаётся ровно одна `pickup_overdue` с корректным
  `overdueMinutes`;
- переход работает для `waiting_logist`, `assigned` и `in_progress`;
- `completed` и `cancelled` не получают новую причину;
- повторный запуск worker не создаёт дубль;
- при переходе увеличиваются `version` и `updatedAt`, сохраняются history/audit;
- outbox содержит один `order.updated`, а все три управленческие роли получают
  одинаковую новую проекцию.

В mock-режиме мобильное приложение может пересчитывать устаревший
`pickup_soon` при чтении, чтобы демонстрация не показывала неверный бейдж. Эта
логика не заменяет backend worker и не должна переноситься в production API.

### 4.6. Финансовый план заказа

Подробные правила расчёта, ролей, сохранения после отказа и API находятся в
[`docs/logist-financial-conditions.md`](logist-financial-conditions.md).

В ответе заказа backend возвращает сохранённый план условий логиста:

```ts
interface OrderFinancialPlan {
  plannedExecutorPaymentMinor: number;
  companyRemainderMinor: number | null;
  recordedAt: string;
  recordedBy: ActorSummary;
}
```

План хранится отдельно от активного назначения. Если срочный водитель
отказался, подтверждение истекло, логист снял ожидание или борт стал
недоступен, `OrderFinancialPlan` сохраняется, а назначение закрывается в
истории. Это позволяет логисту увидеть ранее заданную выплату при повторном
назначении.

`companyRemainderMinor` backend рассчитывает транзакционно как
`clientPriceMinor - plannedExecutorPaymentMinor` и не принимает готовую маржу
от mobile-клиента. Если выплата не задана, план и остаток возвращаются `null`
и строки не показываются. При новых условиях логист обновляет план, а старое
значение остаётся в истории назначения. Выплата должна быть положительной, но
может превышать цену клиента: в этом случае backend сохраняет отрицательный
`companyRemainderMinor`, не блокирует назначение и возвращает отрицательный
остаток управленческой проекции.

## 5. Статусы и переходы

### 5.1. Плановый заказ

```text
waiting_logist
  → assigned + assignment.scheduled
  → in_progress
  → completed
```

Для планового назначения:

- активная смена при назначении не обязательна;
- борт должен быть технически доступен;
- слот не должен пересекаться с другими заказами;
- подтверждение водителя не требуется;
- будущий водитель увидит заказ после открытия смены на этом борту.

### 5.2. Срочный заказ

```text
waiting_logist
  → assigned + pending_driver
  → assigned + confirmed
  → in_progress
  → completed
```

Возвраты:

```text
assigned + pending_driver
  → waiting_logist + driver_rejected
  → waiting_logist + driver_confirmation_timeout
  → waiting_logist + manual_attention
  → waiting_logist + resource_unavailable
```

При возврате заказа публичный `Order.status` не становится `cancelled`.
`cancelled` у закрытого назначения — историческое состояние конкретной
попытки назначения, а не отмена самого заказа.

## 6. Алгоритм проверки доступности борта

Команда назначения должна повторно проверять всё на backend, даже если список
кандидатов уже был показан frontend.

### 6.1. Борт недоступен, если

- транспорт технически неисправен, неактивен или заблокирован;
- временной интервал пересекается с активным или запланированным рейсом;
- для срочного заказа нет активной смены;
- для срочного заказа у смены нет активного водителя;
- класс заказа несовместим с возможностями борта;
- версия заказа устарела;
- найдено другое активное назначение, которое нельзя безопасно заменить.

### 6.2. Предупреждение

Если пересечения нет, но запас до предыдущего или после следующего рейса
меньше 30 минут, кандидат остаётся selectable с предупреждением. Backend должен
вернуть структурированный источник риска:

```json
{
  "warningSources": ["previous_order", "next_order"],
  "warningReasons": ["short_turnaround_before", "short_turnaround_after"]
}
```

Frontend подсвечивает именно интервал соседнего заказа, который создаёт риск,
а не свободный интервал.

### 6.3. Повторная проверка

Проверка и запись назначения должны выполняться в одной транзакции или под
эквивалентной блокировкой. Нельзя сначала прочитать доступность, а потом
назначить отдельной незащищённой операцией.

## 7. REST API

Все ответы используют текущий envelope:

```json
{ "data": {}, "meta": { "requestId": "uuid" } }
```

Все мутации требуют Bearer token, `Idempotency-Key` и `expectedVersion`.

### 7.1. Список заказов логиста

```http
GET /api/v1/logist/orders?status=waiting_logist&priority=urgent&cursor=...&limit=30
```

Поддержать:

- `search` по публичному номеру, адресу и заказчику;
- `status`, `priority`, `attentionReason`;
- cursor pagination;
- сортировку по операционной срочности и `scheduledAt`;
- безопасную проекцию для каждой роли.

### 7.2. Детали заказа

```http
GET /api/v1/orders/{orderId}
```

Для логиста ответ должен включать:

- статус, приоритет, класс, даты и интервал;
- маршрут и операцию;
- цену клиента и плановую выплату;
- назначенный борт;
- активную смену и вычисленного текущего водителя;
- trip stage;
- активные причины внимания;
- `version` и `historyCount`.

### 7.3. Кандидаты бортов

```http
GET /api/v1/logist/orders/{orderId}/vehicle-candidates
```

Ответ группирует кандидатов:

```ts
interface VehicleCandidate {
  vehicleId: string;
  boardNumber: string;
  model: string;
  plateNumber: string;
  serviceClass: 'standard' | 'vip';
  technicalStatus: string;
  activeShift: {
    id: string;
    driver: { id: string; name: string };
    startedAt: string;
  } | null;
  availability: 'available' | 'warning' | 'unavailable';
  freeInterval: { start: string; end: string } | null;
  previousOrder: NeighborOrder | null;
  nextOrder: NeighborOrder | null;
  warningSources: ('previous_order' | 'next_order')[];
  blockedReason: string | null;
}
```

### 7.4. Назначение на борт

```http
POST /api/v1/logist/orders/{orderId}/assignments
```

```json
{
  "vehicleId": "vehicle-12",
  "durationMinutes": 90,
  "plannedExecutorPaymentMinor": 160000,
  "expectedVersion": 7
}
```

Backend сам определяет активную смену и водителя. Нельзя принимать от mobile
клиента `driverId`, `activeVehicleShift` или полную модель автомобиля как
источник истины.

Результат:

- planned → `Order.status = assigned`, assignment `scheduled`;
- urgent → `Order.status = assigned`, assignment `pending_driver`,
  `confirmationExpiresAt = assignedAt + 5 минут`;
- создаётся `DriverTrip`;
- повышается версия;
- добавляется история;
- публикуется `order.status_changed`.

### 7.5. Переназначение

```http
POST /api/v1/logist/orders/{orderId}/assignments/reassign
```

Команда закрывает предыдущее назначение как `superseded`, проверяет новый
борт и создаёт новую попытку назначения в одной транзакции. Для срочного
заказа новый борт снова должен иметь активную смену и водителя.

Допустимое исходное состояние — только `assigned + scheduled` либо
`assigned + confirmed`, то есть до начала выполнения. Обычное
переназначение запрещено для `pending_driver`, `in_progress`, `completed` и
`cancelled`. В текущем продукте endpoint и соответствующие UI-команды доступны
только роли `logist`; admin остаётся read-only, пока это отдельно не согласовано.

Транзакция обязана проверить `expectedVersion` и `idempotencyKey`, сохранить
в history/audit старый и новый `vehicleId` и статус старой попытки
`superseded`, повысить версию и положить `order.updated` в outbox. Повтор с тем
же ключом возвращает уже созданную проекцию и не создаёт вторую попытку.

Для mobile-истории нельзя отдавать старый борт только UUID. Оба значения
должны содержать display-проекцию борта:

```json
{
  "field": "vehicleId",
  "before": "a0cdf3ff-f1e1-44c4-9a1e-1ceaa4875b95",
  "beforeDisplay": "AA 1111 AA",
  "beforeSecondaryDisplay": "Mercedes",
  "after": "5582aed0-ca31-4f70-b314-97b5664554c9",
  "afterDisplay": "AA 2222 AA",
  "afterSecondaryDisplay": "Mercedes"
}
```

`beforeDisplay` и `afterDisplay` — регистрационный номер/подпись борта,
`beforeSecondaryDisplay` и `afterSecondaryDisplay` — модель. Допустим также
вложенный формат `before: { id, plateNumber, model }` и `after: { id,
plateNumber, model }`, но после нормализации HTTP-адаптер должен получить те же
четыре display-поля. Нельзя использовать `currentVehicle` для `before`: это
приведёт к неверной истории после переназначения.

### 7.6. Отмена ожидания логистом

```http
POST /api/v1/logist/orders/{orderId}/assignments/cancel-pending
```

Допустима только для `urgent + assigned + pending_driver`.

Результат:

- заказ возвращается в `waiting_logist`;
- борт и активная смена снимаются с текущей проекции заказа;
- прежняя попытка получает исторический `cancelled`;
- создаётся единственная активная `manual_attention`:
  `Водій не підтвердив готовність — потрібне нове призначення`;
- версия, история и событие обновляются атомарно.

В mobile UI текущего этапа команда находится только на экране ожидания
срочного заказа. Карточка `Очікує підтвердження` во вкладке `У роботі`
открывает этот экран напрямую; детали заказа не создают вторую точку входа.
Это не меняет серверное правило одной `pending_driver` попытки.

### 7.7. Подтверждение проверки назначения

```http
POST /api/v1/logist/orders/{orderId}/assignment-review/confirm
```

Команда допустима только для `assigned + scheduled/confirmed`, когда есть
активная причина `order_changed`. Она не изменяет `vehicleId`, assignment,
статус заказа или этап рейса: в одной транзакции закрывает только активные
записи `order_changed` через `resolvedAt/resolvedBy`, повышает `version`,
добавляет audit/history и публикует `order.updated` через outbox.

`pickup_soon`, `pickup_overdue` и любые другие причины остаются активными.
Как и остальные команды, endpoint требует `expectedVersion` и
`idempotencyKey` и доступен только `logist`. В mobile detail подтверждение
открывается через review-модалку после изменения заказа диспетчером: явное
`Залишити поточний борт` закрывает только `order_changed`, а
`Змінити призначення` передаёт логиста в уже существующую модалку условий или
выбора борта. Закрытие модалки не вызывает команду.

### 7.8. Сообщение о проблеме во время выполнения

```http
POST /api/v1/logist/orders/{orderId}/execution-problems
```

Команда допустима только для `in_progress`. Она создаёт или заменяет активную
`manual_attention` с `details.action = in_progress_problem_reported`, но не
снимает борт, не закрывает assignment и не меняет `Order.status` или
`tripStage`. Это фиксация операционного риска, а не скрытое переназначение.

Команда также обязана быть транзакционной, versioned и идемпотентной, записать
audit/history и `order.updated` в outbox. Доступна только `logist`.

### 7.9. Таймаут

```http
POST /api/v1/logist/orders/{orderId}/assignments/timeout
```

Обычно таймаут фиксирует worker/job по `confirmationExpiresAt`, а endpoint
нужен для безопасной идемпотентной обработки после reconnect или восстановления
очереди. Повтор не должен создавать новую причину или историю.

Результат — `waiting_logist + driver_confirmation_timeout`.

### 7.10. Ответ водителя

```http
POST /api/v1/driver/trips/{tripId}/accept
POST /api/v1/driver/trips/{tripId}/reject
POST /api/v1/driver/trips/{tripId}/vehicle-problem
```

Backend получает водителя из Bearer token и активной смены, а не из body.

Отказ принимает:

```json
{
  "reason": "cannot_arrive_on_time",
  "comment": null,
  "expectedVersion": 8
}
```

Допустимые причины:

- `cannot_arrive_on_time`;
- `order_conditions_mismatch`;
- `driver_unavailable`;
- `other` — комментарий обязателен;
- `vehicle_problem` — отдельный двухшаговый breakdown-flow.

Обычный отказ создаёт одну активную `driver_rejected` с понятным summary и
техническим кодом/комментарием в `details`. Проблема борта атомарно завершает
смену, блокирует транспорт, закрывает рейс и создаёт только
`resource_unavailable`.

### 7.11. Этапы выполнения

```http
POST /api/v1/driver/trips/{tripId}/transition
```

```json
{
  "stage": "departed_to_pickup",
  "expectedVersion": 9
}
```

Сервер проверяет владельца активной смены, допустимость перехода и атомарно
обновляет `DriverTrip`, `Order.status`, `tripStage`, версию и историю.

## 8. Синхронизация, outbox и realtime

Использовать transaction + outbox:

1. транзакция изменяет заказ, assignment, trip, shift/vehicle и history;
2. в той же транзакции создаётся outbox-событие;
3. worker публикует событие после commit;
4. повторная доставка безопасна по `eventId` и `version`.

Публичные события заказа:

- `order.created`;
- `order.updated`;
- `order.status_changed`.

События ресурсов:

- `shift.started`;
- `shift.ended`;
- `vehicle.status_changed`.

Не вводить отдельные публичные `order.assigned`, `order.completed` или
`order.cancelled`: это изменения общей проекции заказа.

WebSocket payload должен быть минимальным:

```json
{
  "eventId": "uuid",
  "type": "order.status_changed",
  "orderId": "uuid",
  "version": 9
}
```

После события клиент делает `GET /api/v1/orders/{id}`. После reconnect и
возврата из background выполняется refresh. При отсутствии WebSocket mobile
использует polling раз в 30 секунд.

Push для водителя может содержать номер, время подачи, борт и действие, но не
должен содержать цену клиента, маржу или финансовые данные других ролей.

### 8.1. Единая рабочая проекция ролей

После `assignVehicle` сервер не создаёт отдельные записи для рабочего списка
логиста, диспетчера или администратора. Все три роли получают одну актуальную
проекцию `Order` по `orderId` и `version`:

- плановый заказ (`assigned + scheduled`) сразу виден в рабочем списке логиста;
- срочный заказ (`assigned + pending_driver`) виден в секции ожидания
  подтверждения;
- подтверждение водителя переводит назначение в `confirmed`, а этапы водителя
  обновляют ту же запись до `in_progress` и `completed`;
- отказ, таймаут, ручное снятие или потеря борта возвращают заказ в
  `waiting_logist` с одной последней активной причиной внимания;
- новое назначение закрывает в `attentionReasons` причины прошлого назначения
  (`driver_rejected`, `driver_confirmation_timeout`, `resource_unavailable`,
  `assignment_conflict`, `manual_attention`, `order_changed`) через
  `resolvedAt/resolvedBy`;
  `pickup_overdue` и `pickup_soon` остаются активными для контроля уже
  назначенного заказа в рабочем списке;
- `assignedVehicle` всегда содержит борт, а текущий водитель рассчитывается
  через актуальную активную смену борта. Смена водителя не меняет assignment.

Клиентские списки могут отличаться фильтрами и видимостью полей, но не должны
кэшировать собственные копии статуса. После `order.*` события клиент получает
актуальную проекцию через REST и применяет её только если версия не старше
локальной. Финансовый план исполнителя и остаток компании доступны логисту,
диспетчеру и администратору после записи условий. Они никогда не попадают в
driver projection, водительский рейс, push или realtime-полезную нагрузку.

Управленческая detail/list projection должна возвращать согласованно:

- `attentionReasons` с последней активной причиной и `details`;
- `financialPlan` с выплатой и остатком компании;
- `scheduledEndAt` и `tripStage`;
- `assignedVehicle` и `assignment` без постоянного исполнителя;
- `activeVehicleShift` с текущим водителем борта.

После изменения смены backend публикует новую версию каждого затронутого
заказа. Клиент не должен вычислять текущего водителя по устаревшему
назначению.

## 9. Безопасность и роли

| Операция | Dispatcher | Logist | Driver | Admin |
| --- | --- | --- | --- | --- |
| Создать/редактировать заказ | Да | Нет | Нет | По политике |
| Посмотреть очередь | Нет | Да | Нет | Обзор |
| Назначить борт | Нет | Да | Нет | Нет |
| Принять/отклонить свой рейс | Нет | Нет | Да | Нет |
| Перейти по этапу своего рейса | Нет | Нет | Да | Нет |
| Завершить чужую смену | Нет | Да | Только свою | Да |

Проверять роль, tenant/организацию, видимость заказа, принадлежность trip
активной смене и технический статус борта на каждом command endpoint.

Driver projection отдельно сериализуется и не может случайно наследовать
управленческую финансовую проекцию.

## 10. Ошибки и конкурентность

Обязательные коды:

- `401 UNAUTHORIZED`;
- `403 FORBIDDEN`;
- `404 ORDER_NOT_FOUND` / `TRIP_NOT_FOUND`;
- `409 VERSION_CONFLICT`;
- `409 VEHICLE_UNAVAILABLE`;
- `409 ASSIGNMENT_CONFLICT`;
- `409 URGENT_ASSIGNMENT_NOT_PENDING`;
- `422 VALIDATION_ERROR`;
- `422 OTHER_REASON_COMMENT_REQUIRED`.

Каждый command endpoint обязан быть:

- versioned через `expectedVersion`;
- idempotent через `Idempotency-Key`;
- транзакционным;
- повторяемым после timeout/reconnect;
- защищённым от двойного клика и параллельного назначения.

## 11. Миграции и порядок реализации

### Этап 1. Схема и инварианты

- добавить assignment, trip, attention reason, shift links, version и history;
- добавить уникальные ограничения активной смены;
- добавить индексы по `orderId`, `vehicleId`, `status`, `confirmationExpiresAt`;
- зафиксировать UTC ISO-время и minor units для денег.

### Этап 2. Read API

- расширить `GET /orders`, `GET /orders/{id}`, history;
- добавить логистическую проекцию и candidate endpoint;
- добавить role-safe driver projection.

### Этап 3. Плановое назначение

- транзакционная проверка кандидата;
- `scheduled` assignment и будущий trip;
- история, версия и `order.status_changed`.

### Этап 4. Срочное назначение

- active shift/driver requirement;
- `pending_driver`, дедлайн 5 минут и push;
- accept, reject, vehicle problem, timeout.

### Этап 5. Выполнение и смены

- trip transitions;
- смена водителя на том же борту;
- завершение смены, потеря борта и resource_unavailable.

### Этап 6. Realtime и OpenAPI

- outbox, WebSocket, push;
- Swagger DTO, ошибки, примеры и idempotency headers;
- staging integration tests.

### Этап 7. Подключение mobile

Только после готовности staging заменить frontend-заглушки в
`HttpOrdersService` командами backend. Не менять пользовательскую модель и не
переносить бизнес-проверки только на frontend.

## 12. Обязательные backend-тесты

### Заказ и назначение

- плановый заказ назначается на технически доступный борт без смены;
- срочный заказ отклоняется без активной смены;
- срочный заказ создаёт pending trip и дедлайн ровно 5 минут;
- пересечение временных интервалов блокирует борт;
- запас менее 30 минут возвращается как warning с правильным source;
- конфликт версии не меняет ни заказ, ни assignment, ни history;
- повторный idempotency key не создаёт второе назначение.

### Водитель

- только водитель активной смены может принять/отклонить trip;
- другой водитель не видит trip;
- accept даёт `confirmed` без смены board owner;
- reject возвращает заказ с одной `driver_rejected`;
- `other` без комментария отклоняется атомарно;
- timeout возвращает `driver_confirmation_timeout`;
- повтор отказа/таймаута не дублирует причину;
- vehicle problem завершает смену, блокирует борт и создаёт только
  `resource_unavailable`.

### Выполнение и роли

- каждый этап создаёт правильную версию и историю;
- завершение переводит заказ в `completed`;
- смена водителя сохраняет плановый заказ на борту;
- dispatcher/logist/admin видят одну актуальную проекцию;
- driver response не содержит `clientPriceMinor`;
- старое событие не перезаписывает новую версию;
- повторная доставка outbox-события не создаёт дубль.

### API и эксплуатация

- Swagger соответствует фактическим DTO;
- все ошибки имеют стабильный code и requestId;
- outbox не публикует событие до commit;
- worker таймаута восстанавливается после перезапуска;
- cursor pagination не теряет и не дублирует заказы;
- аудит append-only и доступен согласно роли.

## 13. Definition of Done

Backend можно подключать к mobile, когда:

- все read и command endpoints из раздела 7 доступны на staging;
- реализованы versioning, idempotency и транзакционные проверки;
- принятие, отказ, таймаут, переназначение и поломка синхронизируют order,
  assignment, trip, shift, vehicle и history;
- WebSocket/push сигнализируют об изменении, REST остаётся источником истины;
- водительская проекция не содержит цену клиента;
- Swagger и integration tests обновлены;
- frontend `HttpOrdersService` может удалить `ORDERS_HTTP_NOT_IMPLEMENTED` без
  изменения UX-потока.
