# Backend: события назначений и переназначений для Admin «Останні події»

**Статус:** обязательный HTTP-контракт для реализации backend и проверки на
staging.

## 1. Цель

Администратор должен видеть в `Останні події` и в полной истории не generic
`Дані замовлення оновлено`, а отдельные бизнес-события:

| Действие | Когда создать admin event | Карточка |
| --- | --- | --- |
| Логист назначил борт на плановый заказ | Сразу после commit назначения | `Призначив борт на замовлення` |
| Логист предложил срочный заказ водителю | Не создавать карточку назначения | Нет карточки до решения водителя |
| Водитель принял срочный заказ | Сразу после commit принятия | `Призначив борт на замовлення` |
| Логист переназначил заказ | После commit нового назначения; для нового срочного — после принятия новым водителем | `Перепризначив борт` |

`GET /api/v1/admin/overview` возвращает максимум 7 новых событий, а
`GET /api/v1/admin/events?limit=20&cursor=...` — ту же append-only историю.
Новый отдельный endpoint для admin не нужен: backend обязан записать событие
один раз и включить его в оба уже существующих endpoint’а.

## 2. Общие инварианты

1. Event создаётся в той же database transaction, что и изменение заказа,
   assignment и DriverTrip.
2. Event append-only: завершение рейса, ремонт или новое назначение не меняют
   его snapshots и не удаляют запись.
3. `occurredAt` — время commit действия в UTC; список сортируется по
   `occurredAt DESC, id DESC`.
4. `targetType="order"` и `targetId` всегда равен UUID заказа.
5. `order` и `details.order` — исторический snapshot номера и приоритета, а
   не join к текущему заказу.
6. `actor` — логист, который назначил/переназначил борт. При принятии
   срочного заказа actor всё равно остаётся логистом назначения; водитель
   передаётся отдельным `details.driver`.
7. Повтор того же `Idempotency-Key` не создаёт второй admin event.
8. Один бизнес-commit создаёт ровно одну карточку: не добавлять рядом generic
   `order.updated`/`order.status_changed`, если уже создан
   `order.assigned` или `order.reassigned`.

## 3. Event `order.assigned`

### 3.1 Плановый заказ

После успешного назначения планового заказа (`assignment.status=scheduled`)
создать **одну** запись `order.assigned`. Не ждать начала смены или первого
driver transition.

```json
{
  "id": "event-uuid",
  "type": "order.assigned",
  "title": "Призначив борт на замовлення",
  "description": "PF-2026-001234 · Логіст: Марія Коваль · Водій: Олег Петренко · Борт: Mercedes-Benz Sprinter · AA 1020 ВК",
  "occurredAt": "2026-09-13T10:15:00.000Z",
  "targetType": "order",
  "targetId": "order-uuid",
  "actor": {
    "id": "logist-uuid",
    "fullName": "Марія Коваль",
    "role": "logist"
  },
  "order": {
    "id": "order-uuid",
    "publicNumber": "PF-2026-001234"
  },
  "details": {
    "actor": {
      "id": "logist-uuid",
      "fullName": "Марія Коваль",
      "role": "logist"
    },
    "order": {
      "id": "order-uuid",
      "publicNumber": "PF-2026-001234",
      "priority": "planned",
      "status": "assigned"
    },
    "assignment": {
      "id": "assignment-uuid",
      "status": "scheduled"
    },
    "driver": {
      "id": "driver-uuid",
      "fullName": "Олег Петренко",
      "role": "driver"
    },
    "vehicle": {
      "id": "vehicle-uuid",
      "name": "Mercedes-Benz Sprinter",
      "registrationNumber": "AA 1020 ВК",
      "serviceClass": "standard"
    },
    "before": { "status": "waiting_logist" },
    "after": { "status": "assigned" }
  }
}
```

### 3.2 Срочный заказ

При создании urgent offer с `assignment.status=pending_driver` не создавать
`order.assigned` для admin recentEvents. Это ещё не подтверждённое назначение.

После успешного `POST /api/v1/driver/trips/{tripId}/accept` backend создаёт
**один** `order.assigned` с тем же форматом, но:

```json
{
  "details": {
    "order": { "priority": "urgent", "status": "assigned" },
    "assignment": { "status": "confirmed" },
    "driver": { "id": "driver-uuid", "fullName": "Олег Петренко", "role": "driver" }
  }
}
```

Это бизнес-событие «логист назначил исполнителя, водитель подтвердил
готовность». Не использовать `order.driver_accepted` как единственную
recentEvents-карточку: текущий mobile formatter однозначно форматирует
`order.assigned` как карточку назначения.

## 4. Event `order.reassigned`

Переназначение — отдельное действие, а не пара `order.updated` +
`order.assigned`. Создать одну запись `order.reassigned` с immutable snapshots
старого и нового назначения.

Для планового заказа event создаётся сразу после commit переназначения. Для
срочного заказа, который вновь ожидает ответ водителя, event создаётся только
после принятия нового offer. Его `actor` остаётся логистом, выполнившим
переназначение.

```json
{
  "id": "event-uuid",
  "type": "order.reassigned",
  "title": "Перепризначив борт",
  "description": "PF-2026-001234 · Логіст: Марія Коваль · Борт: Ford Transit · AA 1111 АА → Mercedes-Benz Sprinter · AA 1020 ВК · Водій: Олег Петренко",
  "occurredAt": "2026-09-13T10:20:00.000Z",
  "targetType": "order",
  "targetId": "order-uuid",
  "actor": {
    "id": "logist-uuid",
    "fullName": "Марія Коваль",
    "role": "logist"
  },
  "order": {
    "id": "order-uuid",
    "publicNumber": "PF-2026-001234"
  },
  "details": {
    "actor": {
      "id": "logist-uuid",
      "fullName": "Марія Коваль",
      "role": "logist"
    },
    "order": {
      "id": "order-uuid",
      "publicNumber": "PF-2026-001234",
      "priority": "planned",
      "status": "assigned"
    },
    "previousAssignment": {
      "id": "old-assignment-uuid",
      "status": "superseded",
      "vehicle": {
        "id": "old-vehicle-uuid",
        "name": "Ford Transit",
        "registrationNumber": "AA 1111 АА"
      }
    },
    "assignment": {
      "id": "new-assignment-uuid",
      "status": "scheduled",
      "vehicle": {
        "id": "new-vehicle-uuid",
        "name": "Mercedes-Benz Sprinter",
        "registrationNumber": "AA 1020 ВК"
      }
    },
    "vehicle": {
      "id": "new-vehicle-uuid",
      "name": "Mercedes-Benz Sprinter",
      "registrationNumber": "AA 1020 ВК"
    },
    "driver": {
      "id": "driver-uuid",
      "fullName": "Олег Петренко",
      "role": "driver"
    }
  }
}
```

## 5. Изменение OpenAPI `AdminRecentEvent.details`

Текущая schema `details` закрыта (`additionalProperties: false`), поэтому
backend обязан расширить OpenAPI и response DTO следующими allowlisted полями:

```ts
details: {
  previousAssignment?: {
    id: string;
    status: 'superseded' | 'cancelled' | 'confirmed' | 'scheduled';
    vehicle: VehicleSnapshot;
  };
  assignment?: {
    id: string;
    status: 'scheduled' | 'pending_driver' | 'confirmed';
    vehicle?: VehicleSnapshot;
  };
}
```

`VehicleSnapshot` содержит только `id`, `name`, `registrationNumber` и при
наличии `serviceClass`. Не передавать адреса, телефон клиента, комментарий
диспетчера, цены, выплаты, токены, пароли или ORM relations.

## 6. Хранение и выдача

1. Записать event в постоянный admin business-events journal в той же
   транзакции, что assignment/DriverTrip.
2. Возвращать его newest-first в `recentEvents` ответа
   `GET /api/v1/admin/overview`.
3. Возвращать тот же `id` и snapshots в
   `GET /api/v1/admin/events?limit=20&cursor=...`.
4. Не генерировать event на GET/polling; повторный polling только читает
   историю.
5. Не удалять историческое событие после отмены заказа, ремонта борта,
   завершения рейса или нового переназначения.

## 7. Обязательные integration-тесты backend

1. Плановое назначение создаёт ровно один `order.assigned`; запись видна и в
   overview, и в `/admin/events` с номером заказа, логистом, водителем и
   бортом.
2. Создание urgent offer до решения водителя не создаёт карточку назначения.
3. Принятие urgent offer создаёт ровно один `order.assigned` с
   `assignment.status=confirmed` и фактическим водителем.
4. Отклонение/timeout urgent offer не создаёт `order.assigned`.
5. Плановое переназначение создаёт ровно один `order.reassigned` с разными
   `previousAssignment.vehicle` и `assignment.vehicle`.
6. Срочное переназначение не создаёт событие до принятия нового offer; после
   принятия появляется ровно один `order.reassigned`.
7. Для `order.assigned` и `order.reassigned` нет сопутствующего generic
   `order.updated` с тем же `targetId` и временем действия.
8. Повтор любого исходного запроса с тем же `Idempotency-Key` не дублирует
   assignment, DriverTrip, audit, outbox или admin event.
9. После ремонта/завершения/отмены старые snapshots в history не меняются.

## 8. Граница frontend

Mobile уже обновляет admin overview по HTTP каждые 2 секунды и умеет
форматировать `order.assigned` и `order.reassigned`. После реализации
`previousAssignment.vehicle` mobile нужно подключить этот snapshot к тексту
переназначения, чтобы карточка показывала оба борта в виде `старый → новый`.
Backend не должен ожидать от frontend дополнительных GET по старому борту:
историческая карточка должна быть самодостаточной.
