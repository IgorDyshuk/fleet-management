# HTTP-контракт: скасування замовлення логістом

## Мета

Логіст має змогу скасувати будь-яке **незавершене** замовлення, зокрема вже призначене та таке, що виконується. Команда має атомарно прибрати рейс із активних завдань водія, перевести замовлення у `cancelled`, закрити активні причини уваги та зберегти повну історію.

Станом на 12 вересня 2026 року маршрут
`POST /api/v1/orders/{id}/cancel` опублікований сервером і підключений у
мобільному HTTP-клієнті. Новий паралельний endpoint не потрібен. Цей документ
одночасно фіксує перевірений transport-контракт і вимоги до побічних ефектів,
які не можна повністю довести лише зі Swagger.

## Доступ і маршрут

```http
POST /api/v1/orders/{id}/cancel
Authorization: Bearer <access-token>
Idempotency-Key: <unique-command-key>
Content-Type: application/json
```

- Роль: тільки активний користувач із роллю `logist`.
- Інші ролі отримують `403 FORBIDDEN`.
- `Idempotency-Key` обов'язковий. Ключ має бути унікальним для логічної команди та повторюваним лише для retry тієї самої команди.
- Відповідь успішної команди: `200 OK` або, якщо в сервісі вже прийнято для command endpoints, `201 Created`. Для мобільного клієнта допустимий будь-який `2xx`.

## Запит

Опублікований endpoint приймає версійну команду:

```json
{
  "expectedVersion": 17
}
```

| Поле | Тип | Обов'язкове | Правило |
| --- | --- | --- | --- |
| `expectedVersion` | integer | так | Поточна версія замовлення, `>= 1`. |

Причина скасування в першій версії не потрібна: UI її не збирає. Не слід робити поле обов'язковим. Якщо причину буде додано пізніше, вона має бути optional і не може змінювати контракт цієї команди.

## Успішна відповідь

```json
{
  "data": {
    "id": "0c3f8fa2-456d-4bdb-973a-518872448b7f",
    "publicNumber": "PF-2026-001250",
    "status": "cancelled",
    "workflowStatus": "cancelled",
    "version": 18,
    "assignment": {
      "id": "ab8fd2e5-07a5-4aaf-aefb-c2bde4baa9a1",
      "status": "cancelled",
      "confirmationExpiresAt": null
    },
    "attentionReasons": [],
    "attentionReasonHistory": [
      {
        "code": "pickup_overdue",
        "resolvedAt": "2026-09-11T12:30:00.000Z",
        "resolvedBy": { "id": "…", "name": "Олена Кравченко", "role": "logist" }
      }
    ]
  },
  "meta": { "requestId": "6e8c9434-4cf9-4b7a-a94e-d4444d60c6e4" }
}
```

`data` має відповідати повній `LogistOrder` проєкції, а не лише `{ success: true }` або скороченому command result. Відповідь повинна містити нові `status`, `workflowStatus`, `version`, актуальне `assignment`, `attentionReasons` і `attentionReasonHistory`.

## Допустимі стани

Команда доступна для кожного нетермінального замовлення:

| `status` | `workflowStatus` | Результат |
| --- | --- | --- |
| `waiting_logist` | `queue`, `reassignment` | Скасувати замовлення. |
| `assigned` | `pending_driver`, `assigned` | Скасувати замовлення та активне призначення. |
| `in_progress` | `departed_to_pickup`, `arrived_pickup`, `departed_to_destination` | Скасувати замовлення, призначення та активний рейс водія. |
| `completed` | `completed` | Відхилити: завершене замовлення не змінюється. |
| `cancelled` | `cancelled` | Не створювати другу історичну подію. Повтор того самого `Idempotency-Key` повертає збережену відповідь. |

Сервер не має покладатися лише на клієнтський `status`: перевірка workflow, assignment і driver trip виконується на сервері під блокуванням записів.

## Атомарна транзакція

Усі дії нижче виконуються в одній DB-транзакції. При будь-якій помилці жодна сутність не повинна бути частково змінена.

1. Перевірити Bearer token, активність акаунта, роль `logist`, існування замовлення та `expectedVersion`.
2. Знайти і заблокувати замовлення, його незавершене призначення та пов'язані активні `DriverTrip` (`SELECT … FOR UPDATE` або еквівалент).
3. Перевірити, що замовлення не `completed` і не `cancelled`.
4. Встановити замовленню:

   ```text
   status = cancelled
   workflowStatus = cancelled
   version = previousVersion + 1
   updatedAt = now
   ```

5. Якщо є незавершене assignment (`scheduled`, `pending_driver`, `confirmed`), встановити:

   ```text
   assignment.status = cancelled
   assignment.confirmationExpiresAt = null
   assignment.version = previousVersion + 1
   ```

   Сам запис призначення, дані борта і водія не видаляються: це історичний snapshot.

6. Знайти всі незавершені рейси цього замовлення. Для кожного встановити terminal status `cancelled`, прибрати його з активних driver tasks і заборонити наступні transition-команди.

   До активних належать щонайменше: `pending_driver`, `assigned`, `departed_to_pickup`, `arrived_pickup`, `departed_to_destination`.

7. Для кожної нерозв'язаної `attentionReason` встановити:

   ```text
   resolvedAt = now
   resolvedBy = current logist
   ```

   Не видаляти причини з `attentionReasonHistory`. В `attentionReasons`/`primaryAttentionReason` після команди мають лишатися тільки актуальні нерозв'язані причини; для скасованого замовлення їх не має бути.

8. Створити одну history event:

   ```text
   type = status_changed
   summary = "Логіст скасував замовлення"
   actor = current logist
   statusAtChange = cancelled
   versionBefore = previous order version
   versionAfter = new order version
   changes = [
     { field: "status", before: "<previous status>", after: "cancelled" },
     { field: "assignmentStatus", before: "<previous value|null>", after: "cancelled|null" },
     { field: "resolvedAttentionCodes", before: ["…"], after: [] }
   ]
   ```

   Рівно одна подія створюється на одну успішну команду, включно з рейсом у процесі.

9. Записати результат у idempotency storage та лише після commit опублікувати стандартну подію `order.status_changed` для списків/реального часу.

## Обов'язкове сповіщення водія

Якщо на момент скасування замовлення мало активне призначення на борт з активною зміною водія, сервер має зберегти одержувача **до** закриття assignment/DriverTrip і в тій самій транзакції створити outbox event для цього водія.

```json
{
  "eventId": "<uuid>",
  "schemaVersion": 1,
  "type": "order.status_changed",
  "occurredAt": "2026-09-12T11:50:00.000Z",
  "resources": [
    { "type": "order", "id": "<order-id>", "version": 18 },
    { "type": "driver_trip", "id": "<driver-trip-id>", "version": 7 }
  ],
  "notification": {
    "kind": "order_cancelled",
    "priority": "critical",
    "groupKey": null
  }
}
```

Expo alert для водія:

```text
title: Замовлення скасовано
body: Замовлення PF-2026-001250 скасовано логістом.
```

- Сповіщення надсилається для `pending_driver`, `assigned` і всіх етапів `in_progress`.
- Одержувачем є тільки водій активної зміни борта, якому належав DriverTrip перед скасуванням.
- Якщо замовлення ще не було призначено, driver push не створюється.
- Public number дозволено використовувати в alert-тексті, але не потрібно додавати його в технічний `data` payload.
- Outbox event створюється рівно один раз на успішну idempotent-команду. Retry того самого `Idempotency-Key` не створює друге сповіщення.
- Delivery виконується після commit. Помилка Expo delivery не відкочує вже успішне скасування та обробляється штатним retry worker.

## Важливі межі відповідальності

Скасування **не**:

- переводить борт у ремонт;
- змінює `operationalStatus` борта;
- завершує active shift водія;
- видаляє assignment, trip або історію.

Після скасування активний рейс зникає, але зміна водія може залишитися активною. Це навмисно: у водія можуть бути інші дозволені задачі. Для ремонту потрібна окрема команда maintenance. Вона має бути доступна лише після відсутності active shift/active trip на борту або після явного завершення зміни за чинними правилами.

Екстрене повідомлення водія про реальну поломку є іншим сценарієм: воно атомарно переводить борт у ремонт та повертає/скасовує пов'язані незавершені рейси за окремим контрактом. Його не можна реалізовувати через логістське скасування.

## Помилки

Всі помилки мають повертатися у наявному конверті:

```json
{
  "error": {
    "code": "ORDER_VERSION_CONFLICT",
    "message": "Замовлення вже було змінено іншим користувачем.",
    "details": { "currentVersion": 18 },
    "requestId": "…"
  }
}
```

| HTTP | `error.code` | Коли |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Немає/некоректний `expectedVersion` або `Idempotency-Key`. |
| 401 | `UNAUTHORIZED` | Немає або недійсний access token. |
| 403 | `FORBIDDEN` | Не роль `logist` або неактивний користувач. |
| 404 | `ORDER_NOT_FOUND` | Замовлення не існує або недоступне користувачу. |
| 409 | `ORDER_VERSION_CONFLICT` | `expectedVersion` не дорівнює поточній версії; у `details.currentVersion` повернути актуальне значення. |
| 409 | `ORDER_ALREADY_COMPLETED` | Спроба скасувати завершене замовлення. |
| 409 | `ORDER_ALREADY_CANCELLED` | Новий ключ для вже скасованого замовлення. Ідемпотентний replay попереднього ключа не є помилкою. |
| 409 | `IDEMPOTENCY_KEY_REUSED` | Той самий ключ використано з іншим методом, order id або body. |

## Перевірений OpenAPI-контракт

1. `POST /api/v1/orders/{id}/cancel` вимагає роль `logist`, заголовок
   `Idempotency-Key` і `expectedVersion: integer >= 1` у body.
2. Опис endpoint дозволяє скасування кожного нетермінального замовлення,
   включно з `in_progress`.
3. Успішна відповідь `201` повертає повну `LogistOrder` проєкцію.
4. Мобільний клієнт додатково перевіряє `expectedVersion` та непорожній
   idempotency key до відправлення запиту.
5. Історію, resolved attention reasons, outbox і фактичну доставку
   `order_cancelled` потрібно перевіряти інтеграційними тестами сервера: сама
   OpenAPI-схема не доводить ці транзакційні гарантії.

## Матриця приймання для backend

| Сценарій | Очікуваний результат |
| --- | --- |
| Логіст скасовує `waiting_logist` | `status/workflowStatus = cancelled`, версія +1, одна history event. |
| Логіст скасовує `assigned` з `pending_driver` | assignment і driver offer `cancelled`; у водія пропадає пропозиція. |
| Логіст скасовує `assigned` з `confirmed` | assignment `cancelled`; водій не може розпочати рейс. |
| Логіст скасовує рейс на кожному з трьох execution етапів | order, assignment, active trip terminal `cancelled`; подальший driver transition відхиляється. |
| Скасування призначеного рейсу | Попередньо призначений водій отримує один `order_cancelled` push: «Замовлення {publicNumber} скасовано логістом». |
| Скасування без призначення | Driver push не створюється, бо одержувача немає. |
| Є активні attention reasons | У відповіді немає активних reasons; історія містить ті самі records з `resolvedAt/resolvedBy`. |
| Повторний POST із тим самим ключем/body | Той самий результат, без другої history event і без додаткового version increment. |
| Паралельні скасування з різними ключами | Рівно одна успішна транзакція; друга отримує version/state conflict. |
| Скасування з попередньою версією | `409 ORDER_VERSION_CONFLICT`, дані не змінені. |
| Скасування `completed` | `409 ORDER_ALREADY_COMPLETED`, дані не змінені. |
| Не логіст / неавторизований | `403` / `401`, дані не змінені. |
| Після скасування | Активні списки не містять order; фільтр `Скасовані` містить його; driver active tasks не містять trip. |
| Борт після скасування | Не перейшов у ремонт автоматично, active shift не закрито автоматично. |

## Підключення мобільного клієнта

Frontend використовує реалізацію `HttpOrdersService.cancelOrder`:

```text
POST /api/v1/orders/{id}/cancel
headers: Authorization, Idempotency-Key
body: { expectedVersion }
response: повна LogistOrder проєкція
```

`OrdersStore` застосовує повернуте замовлення. Після успіху detail-екран закриває modal і повертає логіста на реальну попередню сторінку; помилка лишає modal відкритим. Водійський frontend приймає `order_cancelled`, виконує REST resync і показує foreground-повідомлення з номером замовлення; background/terminated alert повністю залежить від серверного Expo delivery.
