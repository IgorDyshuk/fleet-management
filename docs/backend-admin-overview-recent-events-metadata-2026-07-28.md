# Backend task: детальные recentEvents для Admin Overview

Для назначений и переназначений заказов применяется более точный контракт:
[`backend-admin-order-assignment-events.md`](backend-admin-order-assignment-events.md).

Дата: 2026-07-28

## Проблема

В мобильной административной зоне блок `Останні події` берёт данные из:

`GET /api/v1/admin/overview`

Сейчас Swagger для `recentEvents` описывает только:

- `id`;
- `type`;
- `title`;
- `description`;
- `occurredAt`.

Этого недостаточно, чтобы администратор видел конкретику события. Например,
frontend получает общий текст вроде `vehicle.breakdown`,
`Дані користувача оновлено` или `Подія автопарку`, но не всегда получает
снимок объекта, к которому относится событие.

Frontend уже скрывает технические коды и умеет использовать дополнительные
поля, если backend начнёт их отдавать. Но frontend не должен делать
дополнительные `GET /users/:id` или `GET /vehicles/:id` для каждой карточки:
историческое событие должно быть самодостаточным и отражать состояние на момент
действия.

Текущий вид на мобильном экране показывает проблему:

- `Борт переведено в ремонт`;
- описание тоже `Борт переведено в ремонт`;
- нет номера борта;
- нет названия борта;
- нет причины;
- нет автора;
- после завершения ремонта событие `Борт повернуто в роботу` не появляется.

Это значит, что backend либо отдаёт слишком общий event, либо не добавляет
часть важных vehicle events в `recentEvents`.

## Что нужно добавить в `recentEvents`

Каждый event должен содержать безопасный presentation snapshot в `details`
или аналогичном поле, согласованном в OpenAPI.

Минимальная структура:

```json
{
  "id": "uuid",
  "type": "vehicle.breakdown",
  "title": "Борт переведено в ремонт",
  "description": "Mercedes Sprinter · AA 1020 BK · ДТП",
  "occurredAt": "2026-07-28T10:15:00.000Z",
  "details": {
    "vehicle": {
      "id": "uuid",
      "name": "Mercedes Sprinter",
      "registrationNumber": "AA 1020 BK",
      "serviceClass": "standard"
    },
    "reasonCode": "accident"
  }
}
```

Важно: `title` и `description` не должны дублировать друг друга. Если backend
не готов формировать красивые тексты сам, нужно хотя бы отдавать корректный
`type` и `details`, чтобы frontend мог собрать нормальный UI-текст.

Плохой вариант:

```json
{
  "type": "vehicle.breakdown",
  "title": "Борт переведено в ремонт",
  "description": "Борт переведено в ремонт"
}
```

Хороший вариант:

```json
{
  "type": "vehicle.breakdown",
  "title": "Борт переведено в ремонт",
  "description": "AA 1020 BK · ДТП · Водій: Олег Петренко",
  "details": {
    "vehicle": {
      "id": "uuid",
      "name": "Mercedes Sprinter",
      "registrationNumber": "AA 1020 BK",
      "serviceClass": "standard"
    },
    "reasonCode": "accident",
    "reasonLabel": "ДТП",
    "actor": {
      "id": "uuid",
      "fullName": "Олег Петренко",
      "role": "driver"
    }
  }
}
```

## User events

Для событий пользователей нужны:

- target user id;
- target display name;
- role;
- `changedFields`;
- `before` / `after` только для безопасных полей.

Пример смены роли:

```json
{
  "type": "USER_ROLE_CHANGED",
  "title": "Змінено роль користувача",
  "description": "Іван Петренко · Водій → Логіст",
  "details": {
    "targetUser": {
      "id": "uuid",
      "fullName": "Іван Петренко",
      "role": "logist"
    },
    "changedFields": ["role"],
    "before": { "role": "driver" },
    "after": { "role": "logist" }
  }
}
```

Не добавлять в `details`, `description`, audit payload или логи:

- temporary password;
- password hash;
- access token;
- refresh token;
- passwordChangeToken;
- любые секретные auth-данные.

## Vehicle events

Для событий бортов нужны:

- vehicle id;
- vehicle name;
- registrationNumber;
- serviceClass;
- reason/reasonCode для ремонта;
- changedFields/before/after для изменения названия, номера или класса.

Примеры:

- `vehicle.created`:
  `Cadillac Escalade · AA 3344 MP · VIP`
- `vehicle.updated`:
  `Cadillac Escalade · AA 3344 MP · Стандартний → VIP`
- `vehicle.breakdown`:
  `Mercedes Sprinter · AA 1020 BK · ДТП`
- `vehicle.maintenance.completed`:
  `Mercedes Sprinter · AA 1020 BK`

Обязательные события для блока `Останні події`:

- создание борта;
- изменение борта;
- начало ремонта / сообщение о поломке;
- завершение ремонта;
- деактивация борта;
- возврат борта в работу;
- закрепление водителя за бортом;
- снятие водителя с борта.

После команды завершения ремонта backend должен создать recent event с одним
из поддерживаемых типов:

- `vehicle.maintenance.completed`;
- `vehicle.maintenance.complete`;
- `vehicle.restored`;
- `vehicle.restore`.

Предпочтительный тип:

`vehicle.maintenance.completed`

Пример:

```json
{
  "id": "uuid",
  "type": "vehicle.maintenance.completed",
  "title": "Борт повернуто в роботу",
  "description": "AA 1020 BK · Ремонт завершено",
  "occurredAt": "2026-07-28T13:09:00.000Z",
  "details": {
    "vehicle": {
      "id": "uuid",
      "name": "Mercedes Sprinter",
      "registrationNumber": "AA 1020 BK",
      "serviceClass": "standard"
    },
    "previousMaintenance": {
      "reasonCode": "accident",
      "reasonLabel": "ДТП"
    },
    "actor": {
      "id": "uuid",
      "fullName": "Ірина Бондаренко",
      "role": "admin"
    }
  }
}
```

Если после завершения ремонта в `recentEvents` остаётся только старое событие
`vehicle.breakdown`, администратор видит устаревшую картину: кажется, что
борт всё ещё только перевели в ремонт, хотя он уже вернулся в работу.

## Shift events

Если события смен попадают в Admin Overview, для них нужны:

- shift id;
- driver id и display name;
- vehicle id;
- vehicle name;
- registrationNumber;
- reason/endReason, если смена завершена досрочно.

Примеры:

- `shift.started`:
  `Олег Петренко · Renault Trafic · AA 5566 OC`
- `shift.completed`:
  `Олег Петренко · Renault Trafic · AA 5566 OC`
- `shift.force_ended`:
  `Олег Петренко · Mercedes Sprinter · AA 1020 BK · ДТП`

## Сортировка и лимит

`recentEvents` должен возвращать последние важные бизнес-события по
`occurredAt DESC`.

На главном экране frontend показывает 5 последних событий. Поэтому backend
должен либо:

- вернуть уже отсортированный список последних 5 событий;
- либо вернуть больше событий, но тоже отсортированных от новых к старым.

Событие завершения ремонта должно попадать выше события начала ремонта, если
оно произошло позже.

Пример правильного порядка:

1. `vehicle.maintenance.completed` в 13:09.
2. `shift.force_ended` в 12:48.
3. `vehicle.breakdown` в 12:48.
4. `shift.started` в 12:48.

Не нужно показывать в `recentEvents`:

- обычный успешный логин;
- logout без бизнес-смысла;
- heartbeat;
- activity updated;
- refresh token;
- session/access/token events;
- технические system/internal events.

## OpenAPI

Нужно обновить схему `AdminOverview.recentEvents.items`:

- добавить `details`;
- описать допустимые snapshots для user/vehicle/shift/order events;
- указать, что `details` не содержит секретов;
- добавить examples для основных событий.
- явно перечислить поддерживаемые business event types.

## Acceptance

1. Создать пользователя.
2. Изменить пользователю роль.
3. Изменить номер телефона.
4. Создать борт.
5. Изменить класс борта `standard -> vip`.
6. Перевести борт в ремонт с причиной.
7. Завершить ремонт борта.
8. Начать и завершить смену водителя.
9. Запросить `GET /api/v1/admin/overview`.
10. Убедиться, что `recentEvents` содержит конкретные события с target snapshot.
11. Убедиться, что после завершения ремонта есть событие
    `Борт повернуто в роботу`.
12. Убедиться, что событие завершения ремонта находится выше события начала
    ремонта, если оно произошло позже.
13. Убедиться, что title и description не дублируются.
14. Убедиться, что в событиях нет паролей, токенов и hash-значений.
