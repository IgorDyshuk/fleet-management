# Backend: соседние заказы в кандидатах бортов

**Статус:** требуется реализация/проверка backend.
**Кому:** backend.
**Endpoint:** `GET /api/v1/logist/orders/{id}/vehicle-candidates`.
**Роли:** только `logist`.

## 1. Проблема

На HTTP-стенде карточка борта может показывать `Попереднє замовлення —
немає` и `Наступне замовлення — немає`, хотя у этого же борта есть рейс до
или после окна назначаемого заказа. В результате логист не видит реальный
график борта и не может осознанно выбрать его для назначения.

Mobile уже вызывает этот endpoint, читает `previousOrder` и `nextOrder` и
выводит их на карточке. Отдельного frontend-запроса или нового endpoint не
нужно. Исправление относится к server-side projection кандидатов и к её DTO
в OpenAPI.

## 2. Цель

Для **каждого** возвращённого борта сервер должен вернуть ближайшие реальные
рейсы, резервирующие этот борт вокруг окна назначаемого заказа:

- `previousOrder` — ближайший предыдущий рейс;
- `nextOrder` — ближайший следующий рейс.

Эти данные нужны и для визуального расчёта логиста, и для объяснения
`warningSources`. Они не заменяют атомарную проверку, которая выполняется в
команде назначения.

## 3. Временное окно и состав рейсов

### 3.1 Окно кандидата

Сервер получает целевой заказ `T` и строит его окно:

```text
targetStart = T.scheduledAt
targetEnd   = targetStart + durationMinutes
```

Если `durationMinutes` не передан, используется сохранённый
`T.scheduledEndAt`. Если его нет, endpoint должен вернуть `422` с понятным
business-code, а не молча считать нулевую длительность.

### 3.2 Рейсы, которые резервируют борт

В выборку соседей входят все назначения этого борта, которые ещё занимают
ресурс:

- плановое назначение, ожидающее выполнения;
- срочное назначение, ожидающее ответа водителя;
- подтверждённое назначение;
- начатый рейс до его фактического завершения;
- любой другой backend-канонический active/non-terminal assignment.

Не входят отменённые, отклонённые, superseded и завершённые назначения, а
также заказы без актуального назначения на этот борт. Сам целевой заказ `T`
всегда исключается из выборки.

Нельзя отбрасывать рейс только потому, что его водитель уже находится на
смене, рейс уже ожидает выезда или у заказа иной presentation status. Именно
такие рейсы должны резервировать временной слот.

### 3.3 Определение соседей

Для каждого борта используется фактический интервал сохранённого рейса
`[scheduledAt, scheduledEndAt]`:

```text
previousOrder = рейс с максимальным scheduledEndAt,
                где scheduledEndAt <= targetStart

nextOrder     = рейс с минимальным scheduledAt,
                где scheduledAt >= targetEnd
```

Интервалы сравниваются в UTC. Минимальный операционный запас (сейчас 30
минут) влияет на `availability`, `freeInterval` и warning, но не должен
скрывать соседний рейс из `previousOrder`/`nextOrder`.

Если другой активный рейс пересекает целевое окно, борт имеет
`availability: "unavailable"`. Такой рейс должен участвовать в server-side
валидации назначения; при необходимости его можно дополнительно вернуть в
будущем поле `conflictingOrder`. В рамках этого изменения нельзя подменять
реального соседа вымышленным свободным интервалом.

### 3.4 Предупреждение о недостаточном запасе

Если пересечения нет, борт остаётся selectable, но сервер обязан рассчитать
операционный запас с обеих сторон целевого окна:

```text
beforeMinutes = targetStart - previousOrder.scheduledEndAt
afterMinutes  = nextOrder.scheduledAt - targetEnd
```

При `0 <= beforeMinutes < 30` вернуть:

```json
{
  "availability": "warning",
  "warningSources": ["previous_order"],
  "warningReasons": ["short_turnaround_before"]
}
```

При `0 <= afterMinutes < 30` вернуть:

```json
{
  "availability": "warning",
  "warningSources": ["next_order"],
  "warningReasons": ["short_turnaround_after"]
}
```

Если оба запаса меньше 30 минут, вернуть оба source и оба code. Запас ровно
30 минут не является предупреждением; пересечение (отрицательный запас) —
это `unavailable`, а не warning.

При любом из этих warning соответствующий `previousOrder` или `nextOrder`
обязан быть заполнен. Нельзя вернуть `short_turnaround_before` вместе с
`previousOrder: null`, как на текущем HTTP-стенде: логисту тогда не видно,
какой именно рейс создаёт риск.

## 4. Обязательный HTTP-контракт

Ответ остаётся envelope, уже используемым сервером:

```json
{
  "data": [
    {
      "vehicleId": "6a3d4f12-aaaa-4b2b-8f9e-333333333333",
      "boardNumber": "Cadillac",
      "model": "Cadillac",
      "plateNumber": "AA 3333 AA",
      "serviceClass": "vip",
      "technicalStatus": "ready",
      "activeShift": {
        "id": "shift-1",
        "driver": { "id": "driver-1", "fullName": "Test Driver 1" },
        "startedAt": "2026-08-24T08:00:00.000Z"
      },
      "availability": "warning",
      "freeInterval": {
        "startAt": "2026-08-24T16:35:00.000Z",
        "endAt": "2026-08-24T17:05:00.000Z"
      },
      "previousOrder": {
        "id": "order-16",
        "publicNumber": "PF-2026-000016",
        "scheduledAt": "2026-08-24T15:05:00.000Z",
        "scheduledEndAt": "2026-08-24T16:35:00.000Z"
      },
      "nextOrder": {
        "id": "order-20",
        "publicNumber": "PF-2026-000020",
        "scheduledAt": "2026-08-24T21:10:00.000Z",
        "scheduledEndAt": "2026-08-24T22:40:00.000Z"
      },
      "warningSources": ["previous_order"],
      "warningReasons": ["short_turnaround_before"],
      "blockedReason": null
    }
  ],
  "meta": { "requestId": "00000000-0000-4000-8000-000000000001" }
}
```

### 4.1 `NeighborOrder`

`previousOrder` и `nextOrder` **всегда** имеют один из двух вариантов:

```ts
type NeighborOrder = {
  id: string;
  publicNumber: string; // Допустим legacy-алиас orderNumber, но не оба обязательны.
  scheduledAt: string; // ISO-8601 UTC
  scheduledEndAt: string | null; // ISO-8601 UTC, null только при реально отсутствующем плане
} | null;
```

Поле `scheduledAt` не может называться `scheduled_at`, а `publicNumber` —
`public_number`: mobile HTTP-adapter работает с текущим camelCase-контрактом.
Не возвращать `{}` вместо `null`.

`warningReasons` — машинные коды, не пользовательские тексты. Server не
должен подменять их произвольным локализованным текстом; mobile должен
преобразовать `short_turnaround_before` в понятное предупреждение, например
`Після попереднього рейсу залишається лише 20 хв запасу`, и
`short_turnaround_after` — в `До наступного рейсу залишається лише 20 хв`.
При этом источник риска определяется только через `warningSources` и
соответствующий объект соседа. Текущий показ на UI сырого
`short_turnaround_before` — отдельная frontend-задача, но он не отменяет
обязанность backend вернуть полноценный соседний заказ.

В OpenAPI нужно описать `NeighborOrderDto` с этими required-полями и
использовать его в `VehicleCandidateDto`. Нельзя оставлять
`additionalProperties: true`, поскольку такая схема не защищает интеграцию.

## 5. Транзакционные и производительные требования

- Endpoint read-only: не меняет `Order`, `Assignment`, `DriverTrip`, их
  версии, историю и push-события.
- Все кандидаты в одном ответе строятся из согласованного snapshot/transaction
  read, чтобы `availability`, `freeInterval`, соседи и `warningSources` не
  противоречили друг другу.
- Выборка соседей должна выполняться batch-query для всех candidate vehicle ID,
  а не N+1 запросом на каждый борт.
- Команда `POST .../assignments` обязана повторно атомарно валидировать тот же
  график. Ответ кандидатов — подсказка для UI, а не разрешение на небезопасное
  назначение.

## 6. Acceptance criteria и тесты backend

### A. Предыдущий рейс

1. На Cadillac есть активное плановое/подтверждённое назначение
   `PF-2026-000016`, `15:05–16:35`.
2. Для другого заказа запрашиваются кандидаты с окном `17:05–20:35`.
3. В Cadillac-кандидате приходит `previousOrder` с номером, `id`, началом и
   окончанием `PF-2026-000016`; он не равен `null`.

### B. Следующий рейс

1. Добавить на тот же борт активное будущее назначение `21:10–22:40`.
2. В ответе `nextOrder` содержит именно его, а не произвольный более поздний
   рейс.

### C. Ближайший, а не любой

При двух предыдущих и двух следующих рейсах вернуть только ближайший по
соответствующей границе окна.

### D. Статусы

Параметризованным тестом проверить, что соседями считаются плановый,
`pending_driver`, подтверждённый и начатый рейс; terminal/cancelled/rejected/
superseded — не считаются.

### E. Пересечение

Если активный рейс пересекает целевое окно, кандидат `unavailable`, а команда
назначения возвращает тот же бизнес-конфликт. Рейс не исчезает из расчёта
из-за его stage или активной смены.

### F. Предупреждение до и после окна

1. Предыдущий рейс заканчивается за 29 минут до `targetStart`: кандидат
   `warning`, `previousOrder` заполнен, `warningSources` содержит только
   `previous_order`, `warningReasons` — `short_turnaround_before`.
2. Следующий рейс начинается через 29 минут после `targetEnd`: кандидат
   `warning`, `nextOrder` заполнен, `warningSources` содержит только
   `next_order`, `warningReasons` — `short_turnaround_after`.
3. При ровно 30 минутах с обеих сторон warning отсутствует.
4. При двух 29-минутных зазорах возвращаются оба source, оба code и оба
   соседних заказа.
5. В integration-тесте не допускаются комбинации
   `short_turnaround_before + previousOrder: null` и
   `short_turnaround_after + nextOrder: null`.

### G. DTO и integration

1. OpenAPI описывает `NeighborOrderDto`, без свободного
   `additionalProperties`.
2. Integration-тест вызывает HTTP endpoint как логист и проверяет точные
   camelCase-ключи внутри `previousOrder`/`nextOrder`.
3. Контрактный mobile-тест с фактическим ответом сервера показывает номера и
   интервалы в двух колонках, а не `немає`.

## 7. Не входит в задачу

- Новый mobile endpoint или переработка карточки кандидата.
- Автоматическое назначение по соседним рейсам.
- Изменение 30-минутного buffer policy.
- Изменение бизнес-правил конфликтов уже существующих назначений.

После backend-фикса frontend должен получить корректные данные без отдельной
доработки. Если server contract намеренно будет использовать snake_case или
другие названия полей, это должно быть отдельным согласованным API-изменением
с одновременным обновлением mobile adapter и его контрактных тестов.
