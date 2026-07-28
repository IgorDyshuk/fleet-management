# Backend task: детальные recentEvents для Admin Overview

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

## OpenAPI

Нужно обновить схему `AdminOverview.recentEvents.items`:

- добавить `details`;
- описать допустимые snapshots для user/vehicle/shift/order events;
- указать, что `details` не содержит секретов;
- добавить examples для основных событий.

## Acceptance

1. Создать пользователя.
2. Изменить пользователю роль.
3. Изменить номер телефона.
4. Создать борт.
5. Изменить класс борта `standard -> vip`.
6. Перевести борт в ремонт с причиной.
7. Начать и завершить смену водителя.
8. Запросить `GET /api/v1/admin/overview`.
9. Убедиться, что `recentEvents` содержит конкретные события с target snapshot.
10. Убедиться, что в событиях нет паролей, токенов и hash-значений.

