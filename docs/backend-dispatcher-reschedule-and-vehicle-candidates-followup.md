# Backend: доработка контрактов переноса и кандидатов бортов

**Кому:** backend.
**Статус:** требуется доработка перед финальным подключением mobile.
**Проверенный стенд:** `https://bucket-washtub-sessions.ngrok-free.dev/docs`
**Проверка OpenAPI:** 24.08.2026.

## 1. Что уже есть

На стенде присутствуют оба нужных API:

- `PATCH /api/v1/orders/{id}` — описание операции заявляет, что при переносе
  времени активного, ещё не начатого назначения сервер создаёт или закрывает
  `assignment_conflict` и публикует актуальный `order.updated`;
- `GET /api/v1/logist/orders/{id}/vehicle-candidates` — возвращает
  `previousOrder`, `nextOrder`, `warningSources` и `warningReasons`.

Это хороший базовый результат, но OpenAPI ещё не фиксирует часть данных,
которые mobile должен получать без догадок.

## 2. Обязательная доработка: `assignment_conflict`

### Проблема

Сейчас `AssignmentConflictDetails` содержит:

```ts
{
  conflictingOrderId: string;
  conflictingOrderNumber: string;
  conflictMinutes: number;
  vehicleId: string;
  scheduledAt: string;
  scheduledEndAt: string;
  assignmentId: string;
  assignmentVersion: number;
}
```

Названия `scheduledAt` и `scheduledEndAt` неоднозначны: непонятно, относятся
ли они к изменённому заказу, конфликтующему заказу или самому интервалу
пересечения. Mobile не может надёжно показать текст вида
`Перетин: 24.08, 11:00–11:30`.

### Требуемый DTO

Добавить следующие **обязательные** поля, не заменяя ими существующие поля
без согласованной миграции:

```ts
type AssignmentConflictDetails = {
  vehicleId: string;
  conflictingOrderId: string;
  conflictingOrderNumber: string;
  conflictingScheduledAt: string; // ISO-8601 UTC
  conflictingScheduledEndAt: string; // ISO-8601 UTC
  conflictStartAt: string; // ISO-8601 UTC
  conflictEndAt: string; // ISO-8601 UTC
  conflictMinutes: number;
  assignmentId: string;
  assignmentVersion: number;
};
```

`conflictStartAt` и `conflictEndAt` — именно границы пересечения двух
интервалов, а не начало/конец одного из заказов.

### Runtime-правило

Когда диспетчер переносит будущий назначенный заказ так, что он пересекается
с другим будущим назначением того же борта:

1. Оба назначения и оба `vehicleId` остаются активными.
2. У обоих заказов появляется активный взаимный `assignment_conflict`.
3. Изменённый заказ также получает независимый `order_changed`.
4. Если конфликт устранён переносом или переназначением, причина закрывается
   у обеих сторон с заполнением `resolvedAt` / `resolvedBy`.
5. Один и тот же конфликт не создаёт дублирующих alert/outbox-событий.

Полный исходный контракт: [backend-dispatcher-reschedule-conflict-preservation.md](backend-dispatcher-reschedule-conflict-preservation.md).

## 3. Обязательная доработка: соседи в `vehicle-candidates`

### Проблема

Поля `previousOrder` и `nextOrder` сейчас объявлены в OpenAPI как свободные
объекты с `additionalProperties: true`. Поэтому контракт не гарантирует ни
camelCase-названия, ни обязательные поля соседнего заказа.

### Требуемая OpenAPI-схема

Добавить отдельный строгий DTO и использовать его в `VehicleCandidate`:

```ts
type NeighborOrderDto = {
  id: string;
  publicNumber: string;
  scheduledAt: string; // ISO-8601 UTC
  scheduledEndAt: string | null; // null только если план реально отсутствует
};

type VehicleCandidate = {
  // существующие поля
  previousOrder: NeighborOrderDto | null;
  nextOrder: NeighborOrderDto | null;
};
```

В OpenAPI для `NeighborOrderDto` должны быть перечислены `required` поля,
а `additionalProperties` — `false`. Не использовать `scheduled_at`,
`public_number` или `{}` вместо `null`: mobile HTTP-adapter уже ожидает
camelCase-контракт.

### Runtime-правила

Для целевого окна `[targetStart, targetEnd]`:

- `previousOrder` — активный рейс данного борта с максимальным
  `scheduledEndAt <= targetStart`;
- `nextOrder` — активный рейс с минимальным
  `scheduledAt >= targetEnd`;
- terminal/cancelled/rejected/superseded назначения не учитываются;
- пересечение делает кандидата `unavailable`, а не скрывает реальный рейс;
- зазор менее 30 минут создаёт `warning`, причём
  `short_turnaround_before` всегда сопровождается непустым `previousOrder`,
  а `short_turnaround_after` — непустым `nextOrder`.

Полный исходный контракт: [backend-vehicle-candidates-adjacent-orders-contract.md](backend-vehicle-candidates-adjacent-orders-contract.md).

## 4. Обязательные тесты backend

### A. Перенос времени

1. Создать два будущих активных назначения одного борта.
2. Изменить время первого через `PATCH /api/v1/orders/{id}` так, чтобы
   интервалы пересеклись.
3. Проверить у обоих заказов сохранённое назначение и взаимный
   `assignment_conflict` со всеми восемью полями выше.
4. Проверить отдельный `order_changed` у изменённого заказа.
5. Устранить пересечение и проверить закрытие конфликта у обеих сторон.

### B. Кандидаты бортов

1. Для целевого заказа запросить `vehicle-candidates` у борта с рейсом до
   окна и рейсом после него.
2. Проверить точные ключи `id`, `publicNumber`, `scheduledAt`,
   `scheduledEndAt` в `previousOrder` и `nextOrder`.
3. Проверить ближайший, а не произвольный рейс при нескольких соседях.
4. Проверить 29-минутный зазор до/после: `warning` и соответствующий сосед.
5. Проверить ровно 30 минут: warning отсутствует.
6. Проверить пересекающийся рейс: кандидат `unavailable`, и команда
   назначения атомарно возвращает тот же бизнес-конфликт.

## 5. Критерий готовности

Задачу можно считать готовой к финальному подключению, когда:

- OpenAPI содержит строгий `NeighborOrderDto`;
- `AssignmentConflictDetails` содержит явные даты конфликтующего заказа и
  самого пересечения;
- integration-тесты из раздела 4 проходят;
- тестовый стенд с логистским и диспетчерским доступом позволяет повторить
  эти сценарии по HTTP.

До этого mobile может использовать уже добавленные endpoint и поля для
предварительной интеграции, но не должен считать отсутствие/форму соседей и
деталей конфликта стабильной гарантией API.
