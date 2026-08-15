# Доработки backend API перед подключением мобильного диспетчера

## Цель

Основной контракт заказов уже появился в staging Swagger. Мобильный frontend можно начинать подключать, но перед финальной приёмкой нужно исправить три расхождения в OpenAPI и подтвердить несколько сценариев на живом сервере.

Swagger staging: `https://513b-178-115-36-20.ngrok-free.app/docs`

Связанный полный контракт: [backend-dispatcher-mobile-orders-integration.md](./backend-dispatcher-mobile-orders-integration.md).

## Статус проверки staging — 02.08.2026

Базовые endpoints и модель заказа уже готовы: есть список, создание, детали,
редактирование, история, справочник операций, `serviceClass: standard | vip`,
клиентские статусы, `createdAt`, `createdBy`, `version` и `expectedVersion`.

Однако включать HTTP-логику диспетчера для пользователей ещё нельзя. В текущем
OpenAPI остаются четыре блокера:

1. `dispatcherComment` в `CreateOrderDto` и `UpdateOrderDto` имеет тип
   `object`, а должен быть текстом или `null`.
2. `deceasedWeightKg` и `clientPriceMinor` имеют тип `number`, поэтому контракт
   допускает дробные значения вместо целых.
3. `clientPriceMinor` не является обязательным полем `Order`, а отдельная
   безопасная проекция заказа для водителя не зафиксирована.
4. `GET /api/v1/admin/overview` возвращает устаревшие отдельные типы событий
   (`order.assigned`, `order.completed`, `order.cancelled` и др.) и не
   гарантирует данные навигации/автора для карточки заказа.

После исправлений нужен один совместный integration-прогон из раздела
«Подтвердить поведение на staging». Только после него mobile переключает
`UnsupportedOrdersService` на `HttpOrdersService`.

## 1. Исправить тип `dispatcherComment`

### Сейчас

В `CreateOrderDto` и `UpdateOrderDto` поле описано так:

```json
"dispatcherComment": {
  "type": "object",
  "nullable": true
}
```

### Нужно

Комментарий — обычный текст, поэтому в DTO и Swagger он должен быть строкой или `null`:

```ts
dispatcherComment?: string | null;
```

OpenAPI:

```json
"dispatcherComment": {
  "type": "string",
  "nullable": true
}
```

### Проверка

- `POST /api/v1/orders` принимает строку и `null`;
- `PATCH /api/v1/orders/{id}` принимает строку, замену строки и очистку комментария через `null`;
- в `Order` и `OrderHistoryEntry.changes` значение возвращается как `string | null`.

## 2. Зафиксировать целочисленные значения веса и цены

### Сейчас

В Create/Update DTO поля `deceasedWeightKg` и `clientPriceMinor` описаны как `number`.

### Нужно

| Поле | Тип | Валидация | Смысл |
| --- | --- | --- | --- |
| `deceasedWeightKg` | `integer` | `minimum: 1` | Вес покойного в килограммах |
| `clientPriceMinor` | `integer` | `minimum: 0` | Цена для клиента в копейках |

Пример: `1250000` означает `12 500,00 грн`.

Не использовать `float`/`double` для цены. Значения `85.5` и `1250000.5` должны получать `422 VALIDATION_ERROR`.

## 3. Зафиксировать видимость цены в схемах ответа

### Сейчас

В `Order` есть `clientPriceMinor`, но поле не находится в `required`. В описании указано, что его нет в driver projection, но это не выражено отдельной схемой.

### Нужно

1. Для dispatcher и logist гарантированно возвращать `clientPriceMinor` в каждом `Order`-ответе: список, детали, POST и PATCH.
2. Для driver использовать отдельную схему, например `DriverOrder`, в которой этого поля вообще нет.
3. Не передавать цену для клиента в driver REST-ответах, WebSocket-событиях и push payload.

Рекомендуемая схема:

```ts
type DispatcherOrder = Order & {
  clientPriceMinor: number;
};

type DriverOrder = Omit<Order, 'clientPriceMinor'>;
```

В Swagger поле `clientPriceMinor` должно быть обязательным в схеме dispatcher/logist-проекции.

## 4. События заказов в админском «Огляд»

Каждое значимое событие заказа должно попадать в ответ
`GET /api/v1/admin/overview` → `recentEvents`, чтобы администратор видел
актуальную картину работы диспетчеров и логистов.

### Обязательные события

- `order.created` — диспетчер создал заказ;
- `order.updated` — диспетчер или логист изменил данные заказа;
- `order.status_changed` — изменился статус заказа, включая первое назначение исполнителей, начало работы, завершение и отмену.

`order.assigned`, `order.completed` и `order.cancelled` не нужны как отдельные
типы событий. Если серверу они необходимы для внутренней технической обработки,
они не должны попадать в публичную ленту `recentEvents` и историю, которую
отображает mobile frontend.

### Статусы заказа

| Код | Текст в приложении | Когда устанавливается |
| --- | --- | --- |
| `waiting_logist` | Очікує логіста | Диспетчер создал заказ |
| `assigned` | Виконавців призначено | Логист назначил исполнителей |
| `in_progress` | Виконується | Исполнители начали работу |
| `completed` | Завершено | Заказ выполнен |
| `cancelled` | Скасовано | Заказ отменён |

Заказ создаётся с `waiting_logist`. Каждый последующий переход создаёт ровно
одно событие `order.status_changed`, в котором явно передаются старый и новый
статусы. Не кодировать статус в имени события: использовать
`order.status_changed`, а не `order.status_changed.in_progress`.

### Данные события

Каждая карточка в `recentEvents` должна возвращать общий набор полей:

```ts
type OrderRecentEvent = {
  id: string; // UUID конкретной записи события
  type: 'order.created' | 'order.updated' | 'order.status_changed';
  title: string; // готовый украинский заголовок для карточки
  description: string; // готовая краткая украинская строка для карточки
  occurredAt: string; // ISO 8601 UTC
  targetType: 'order';
  targetId: string; // UUID заказа
  actor: {
    id: string;
    fullName: string;
    role: 'dispatcher' | 'logist' | 'driver' | 'admin';
  };
  order: {
    id: string;
    publicNumber: string; // например, PF-2026-001250
  };
  details: Record<string, unknown>; // состав зависит от type
};
```

`occurredAt` — фактическое время действия, а не время плановой подачи заказа.
`title` и `description` сервер возвращает уже готовыми для отображения на
украинском языке. Они не должны содержать цену для клиента, оплату исполнителей
или маржу компании.

#### 4.1. Создание: `order.created`

Возвращается один раз после успешного создания заказа. Начальный статус всегда
`waiting_logist`.

```json
{
  "id": "8a70c990-0e24-4c51-bfa0-0c3f730f8591",
  "type": "order.created",
  "title": "Створено замовлення",
  "description": "PF-2026-001250 · Диспетчер Іван Петренко",
  "occurredAt": "2026-08-01T10:25:00.000Z",
  "targetType": "order",
  "targetId": "9d6a726d-fd7f-4b80-91c8-97e6f48d38d3",
  "actor": {
    "id": "dispatcher-uuid",
    "fullName": "Іван Петренко",
    "role": "dispatcher"
  },
  "order": {
    "id": "9d6a726d-fd7f-4b80-91c8-97e6f48d38d3",
    "publicNumber": "PF-2026-001250"
  },
  "details": {
    "initialStatus": "waiting_logist"
  }
}
```

#### 4.2. Редактирование полей: `order.updated`

Создаётся только если были изменены поля заказа, но не статус. Одно сохранение
создаёт одно событие, даже если пользователь изменил несколько полей.

```json
{
  "id": "d344776a-7d6c-41f5-8c58-d8c826466abb",
  "type": "order.updated",
  "title": "Дані замовлення оновлено",
  "description": "Іван Петренко · PF-2026-001250 · Змінено час подачі та адресу доставки",
  "occurredAt": "2026-08-01T10:40:00.000Z",
  "targetType": "order",
  "targetId": "9d6a726d-fd7f-4b80-91c8-97e6f48d38d3",
  "actor": {
    "id": "dispatcher-uuid",
    "fullName": "Іван Петренко",
    "role": "dispatcher"
  },
  "order": {
    "id": "9d6a726d-fd7f-4b80-91c8-97e6f48d38d3",
    "publicNumber": "PF-2026-001250"
  },
  "details": {
    "changedFields": ["scheduledAt", "destinationAddress"],
    "changes": [
      {
        "field": "scheduledAt",
        "before": "2026-08-01T15:20:00.000Z",
        "after": "2026-08-01T16:00:00.000Z"
      },
      {
        "field": "destinationAddress",
        "before": "Київський крематорій, вул. Байкова, 16",
        "after": "Київський крематорій, вул. Байкова, 20"
      }
    ]
  }
}
```

Допустимые значения `changes[].field`: `priority`, `serviceClass`,
`scheduledAt`, `pickupAddress`, `destinationAddress`, `customerName`,
`customerPhone`, `operationTypeId`, `deceasedWeightKg`, `dispatcherComment`.

Если изменена только `clientPriceMinor`, событие всё равно создаётся, но в
`description`, `changedFields` и `changes` цена не возвращается. В этом случае
использовать безопасный текст `Дані замовлення оновлено`, а детальный аудит
цены оставлять в закрытой role-restricted истории dispatcher/logist.

Если заказ находится в `assigned + scheduled/confirmed` и сохранение содержит
критичное для борта поле (`priority`, `serviceClass`, `scheduledAt`,
`pickupAddress`, `destinationAddress`, `operationType`, `deceasedWeightKg` или
`dispatcherComment`), тот же `PATCH` атомарно обновляет заказ и создаёт либо
обновляет активную `order_changed` с `source = dispatcher`. В `details` причины
передаются `changedFields` и `changes[]` с `{ field, before, after }`, чтобы
мобильная detail-страница показывала фактическое изменение. Борт, assignment и
статус не снимаются. До решения логиста повторный `PATCH` обновляет одну и ту
же активную причину, а не добавляет дубликат: новые поля добавляются в
`changedFields`/`changes[]`, а повторное изменение поля сохраняет первое
`before` и обновляет последнее `after`.
Если итоговые значения всех накопленных полей совпали с состоянием до первой
незавершённой правки, сервер закрывает `order_changed` в этом же `PATCH` с
`resolvedBy = dispatcher`; при частичном возврате оставляет только активные
изменения.

Мобильный detail логиста показывает review-модалку: `Залишити поточний борт`
вызывает `assignment-review/confirm`, а `Змінити призначення` открывает выбор
условий или другого борта. Эти команды остаются доступными только логисту.

#### 4.3. Смена статуса: `order.status_changed`

Каждый переход статуса создаёт одно событие. Обязательные поля в `details`:

```ts
{
  previousStatus: 'waiting_logist' | 'assigned' | 'in_progress';
  newStatus: 'assigned' | 'in_progress' | 'completed' | 'cancelled';
}
```

Пример назначения исполнителей:

```json
{
  "id": "uuid",
  "type": "order.status_changed",
  "title": "Статус замовлення змінено",
  "description": "PF-2026-001250 · Логіст Марія Коваль · Очікує логіста → Виконавців призначено",
  "occurredAt": "2026-08-01T10:25:00.000Z",
  "targetType": "order",
  "targetId": "uuid",
  "actor": {
    "id": "logist-uuid",
    "fullName": "Марія Коваль",
    "role": "logist"
  },
  "order": {
    "id": "uuid",
    "publicNumber": "PF-2026-001250"
  },
  "details": {
    "previousStatus": "waiting_logist",
    "newStatus": "assigned"
  }
}
```

Обязательные переходы и тексты карточек:

| Переход | Кто выполняет | `title` | Пример `description` |
| --- | --- | --- | --- |
| `waiting_logist → assigned` | Логист | `Статус замовлення змінено` | `PF-… · Логіст Марія Коваль · Очікує логіста → Виконавців призначено` |
| `assigned → in_progress` | Назначенный исполнитель | `Статус замовлення змінено` | `PF-… · Водій Олег Петренко · Виконавців призначено → Виконується` |
| `in_progress → completed` | Назначенный исполнитель | `Статус замовлення змінено` | `PF-… · Водій Олег Петренко · Виконується → Завершено` |
| `waiting_logist → cancelled` | Диспетчер или логист | `Статус замовлення змінено` | `PF-… · Диспетчер Іван Петренко · Очікує логіста → Скасовано` |
| `assigned → cancelled` | Диспетчер или логист | `Статус замовлення змінено` | `PF-… · Логіст Марія Коваль · Виконавців призначено → Скасовано` |
| `in_progress → cancelled` | Логист или администратор | `Статус замовлення змінено` | `PF-… · Логіст Марія Коваль · Виконується → Скасовано` |

Для `assigned → in_progress` и `in_progress → completed` `actor.role` будет
`driver`; если действие выполняет другой тип исполнителя, backend передаёт его
реальную роль. Нельзя создавать отдельную карточку для назначения исполнителей
или кодировать статус в `type`.

Правила:

1. `targetType` всегда равен `order`, а `targetId` — UUID заказа. По нажатию на карточку mobile admin открывает детали именно этого заказа.
2. События выдаются от новых к старым.
3. Текст должен быть понятен человеку: кто выполнил действие, номер заказа и краткий результат.
4. В `title`, `description` и `details` нельзя передавать цену для клиента, оплату исполнителя или маржу компании.
5. Первое назначение исполнителей и связанная с ним смена статуса отображаются одной карточкой: `Статус замовлення змінено`. В ответах, доступных frontend, не отдавать отдельное событие `order.assigned`.
6. Одно сохранение с несколькими изменениями создаёт одно событие `order.updated`, а не несколько карточек.
7. `completed` и `cancelled` также передаются через `order.status_changed` с соответствующим `newStatus`, а не отдельными event type.
8. Повтор idempotent-команды не создаёт повторное событие.

## 5. Подтвердить поведение на staging

Swagger описывает форму запросов, но не подтверждает бизнес-логику. Нужны integration-тесты и ручная проверка с dispatcher-, logist- и driver-аккаунтами.

### Создание и список

1. Dispatcher создаёт заказ со всеми обязательными полями, включая `VIP`, вес и цену.
2. Сервер возвращает `status: waiting_logist`, `version: 1`, `createdAt`, `createdBy`, `publicNumber` и объект `operationType`.
3. Новый заказ появляется первым в `GET /api/v1/orders` по `createdAt DESC`.

### Редактирование и аудит

1. Dispatcher может изменить все поля формы через `PATCH`.
2. `expectedVersion` обязателен.
3. Несколько изменений в одном PATCH создают ровно одну запись истории.
4. PATCH без фактических изменений не меняет версию и не создаёт запись истории.
5. Устаревшая версия возвращает `409 VERSION_CONFLICT` без изменения заказа.
6. `GET /api/v1/orders/{id}/history` возвращает события от новых к старым.

Для history change с `field: vehicleId` OpenAPI-схема должна описывать не только
технические UUID, но и display-поля обоих бортов:

```json
{
  "field": "vehicleId",
  "before": "old-vehicle-uuid",
  "beforeDisplay": "AA 1111 AA",
  "beforeSecondaryDisplay": "Mercedes",
  "after": "new-vehicle-uuid",
  "afterDisplay": "AA 2222 AA",
  "afterSecondaryDisplay": "Cadillac"
}
```

`beforeDisplay`/`afterDisplay` — регистрационный номер или подпись борта,
`beforeSecondaryDisplay`/`afterSecondaryDisplay` — его модель. Оба набора
обязательны для переназначения; старый борт нельзя оставлять UUID-only.

### Идемпотентность и уведомления

1. Повтор POST или PATCH с одинаковым `Idempotency-Key` возвращает исходный результат без дубля заказа, истории и уведомлений.
2. После `order.created` логист получает уведомление.
3. После `order.updated` уведомление получают логисты и назначенный водитель.
4. Текст и payload уведомления водителя не содержат `clientPriceMinor` или других финансовых данных клиента.

### Админский «Огляд»

1. После создания и изменения данных появляется карточка `order.created` или `order.updated`. После назначения, начала работы, завершения и отмены — только `order.status_changed`.
2. Карточка содержит корректные `targetType: order` и `targetId`.
3. События идут от новых к старым и не дублируются после idempotent-повтора команды.
4. По карточке можно открыть целевой заказ в mobile admin.
5. Карточки и `details` не раскрывают финансовые данные.

## Критерий готовности

Backend готов к полному подключению мобильного диспетчера только если:

- исправлены все четыре блокера из этого документа;
- в Swagger отражены итоговые типы и безопасные проекции;
- успешно пройден сценарий из раздела «Подтвердить поведение на staging»;
- подтверждено, что водитель не получает `clientPriceMinor` ни через REST,
  ни через историю, события или push;
- подтверждено, что в админский «Огляд» попадают только согласованные события
  `order.created`, `order.updated` и `order.status_changed`.

После этого backend можно передавать в mobile-разработку для включения
`HttpOrdersService` вместо текущего `UnsupportedOrdersService`.
