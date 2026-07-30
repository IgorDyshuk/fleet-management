# Project Fleet: синхронизация Swagger для `attentionEvents`

## Что уже работает

Фактический ответ `GET /api/v1/admin/overview` уже возвращает расширенные
данные для события ремонта. Мобильная админка успешно показывает:

- причину ремонта;
- роль и имя автора статуса;
- водителя;
- телефон водителя;
- дату обнаружения и последнего обновления;
- переход в карточку борта.

Серверную логику менять не нужно.

## Что нужно исправить

Swagger/OpenAPI пока описывает `AdminOverview.attentionEvents.items` только
базовыми полями:

```ts
id
targetType
targetId
severity
badge
title
description
occurredAt
```

Нужно добавить в OpenAPI фактически возвращаемые поля:

```ts
problem?: string;
reasonCode?: 'engine' | 'transmission' | 'tire' | 'electrical' | 'accident' | 'other';
reasonLabel?: string;
comment?: string | null;
updatedAt?: string; // date-time

actor?: {
  id?: string | null;
  fullName: string;
  role: 'driver' | 'admin' | 'logist' | 'dispatcher' | 'system';
} | null;

driver?: {
  id: string;
  fullName: string;
  phone?: string | null;
} | null;

vehicle?: {
  id: string;
  name: string;
  registrationNumber: string;
  serviceClass: 'standard' | 'vip';
} | null;
```

## Правила схемы

- Для ремонтного события `problem` или `reasonLabel` должны содержать
  человекочитаемую причину, например `ДТП`, а не общий текст о недоступности
  борта.
- `actor.role` должен позволять frontend отобразить: `Водій`,
  `Адміністратор`, `Логіст`, `Диспетчер` или `Користувач системи`.
- `comment`, `driver` и `actor` могут быть `null`, если их действительно нет.
- В схеме и примерах не должно быть токенов, паролей, хешей или технических
  stack trace.
- Добавить Swagger example события ремонта: причина `ДТП`, водитель как автор,
  борт с номером и датой обновления.

## Проверка

После обновления Swagger открыть `GET /api/v1/admin/overview` и убедиться,
что в `AdminOverview.attentionEvents.items` видны все перечисленные поля.
Фактический JSON ответа и Swagger должны совпадать.
