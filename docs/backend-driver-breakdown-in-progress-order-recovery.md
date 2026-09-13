# Backend: возврат начатого заказа в очередь при поломке борта

**Статус:** обязательное изменение HTTP-логики.

**Причина:** сейчас `POST /api/v1/vehicles/{id}/breakdown` и
`POST /api/v1/driver/trips/{tripId}/vehicle-problem` освобождают только ещё
не начатые назначения. Если водитель уже выехал на подачу, сервер закрывает
смену и переводит борт в ремонт, но оставляет заказ `in_progress` с текущим
назначением на сломанном борту. После ремонта это назначение не является
действующим рейсом, поэтому заказ не виден ни в очереди логиста, ни у нового
водителя — он теряется между проекциями.

## Требуемое правило

При подтверждённой поломке борта любой **незавершённый** заказ этого борта
возвращается в очередь логиста, независимо от того, началось ли движение.

| До поломки | Результат |
| --- | --- |
| `assigned`, любое ненулевое активное назначение | `waiting_logist` + `resource_unavailable` |
| `in_progress`, `departed_to_pickup` | `waiting_logist` + `resource_unavailable` |
| `in_progress`, `arrived_pickup` | `waiting_logist` + `resource_unavailable` |
| `in_progress`, `departed_to_destination` | `waiting_logist` + `resource_unavailable` |
| `completed` или `cancelled` | Не изменять |
| Заказ другого борта | Не изменять |

Это не отмена заказа: клиентский заказ сохраняется, но его старое назначение
становится историческим и больше не может быть восстановлено ремонтом борта.

## Одна транзакция для обоих endpoint’ов

Оба endpoint’а обязаны использовать общий transactional use case:

```text
POST /api/v1/vehicles/{vehicleId}/breakdown
POST /api/v1/driver/trips/{tripId}/vehicle-problem
```

Алгоритм в одной database transaction:

1. Проверить actor, активную смену/рейс, `expectedVersion` и `Idempotency-Key`.
2. Заблокировать борт, его активную смену, все активные назначения и
   `DriverTrip` этого борта.
3. До очистки сохранить immutable snapshot прежнего борта, водителя смены и
   инициатора поломки для каждого затронутого заказа.
4. Перевести борт в `maintenance`/`repair` и завершить смену с
   `endReason=breakdown`.
5. Для каждого заказа борта с `status IN ('assigned', 'in_progress')`:
   - закрыть активный `DriverTrip` как `reassignment`/`interrupted`; он больше
     не должен попадать в `GET /api/v1/orders` водителя;
   - закрыть assignment как `superseded` (либо `cancelled` для
     `pending_driver`);
   - очистить `activeAssignment`, `assignment`, `assignedVehicle`,
     `activeShift`, `activeVehicleShift`, `currentDriver` и `tripStage`;
   - установить `status=waiting_logist`, `workflowStatus=queue`;
   - создать одну активную причину `resource_unavailable`;
   - увеличить версию заказа, записать history/audit и outbox-событие.
6. Commit только если успешно завершены все эффекты. Ошибка откатывает борт,
   смену, рейсы, назначения, заказы, причины внимания и outbox.

## Обязательная HTTP-проекция после commit

Под логистом оба endpoint’а чтения должны вернуть одинаковое состояние:

```http
GET /api/v1/orders
GET /api/v1/orders/{orderId}
```

```json
{
  "status": "waiting_logist",
  "workflowStatus": "queue",
  "assignedVehicle": null,
  "activeAssignment": null,
  "assignment": null,
  "activeVehicleShift": null,
  "currentDriver": null,
  "tripStage": null,
  "attentionReasons": [
    {
      "code": "resource_unavailable",
      "resolvedAt": null,
      "details": {
        "breakdownReason": "engine",
        "vehicleId": "previous-vehicle-id",
        "vehicleBoardNumber": "Борт 12",
        "driverId": "previous-driver-id",
        "driverName": "Іван Петренко",
        "releasedById": "previous-driver-id",
        "releasedByName": "Іван Петренко",
        "releasedByRole": "driver"
      }
    }
  ]
}
```

`resource_unavailable.details` — historical snapshot. После ремонта и новой
смены он не переписывается данными нового водителя.

## Инвариант после ремонта

`POST /api/v1/vehicles/{vehicleId}/complete-maintenance` возвращает только
готовность борта к новой смене. Он **не имеет права**:

- вернуть старое assignment в заказ;
- пересоздать прежний `DriverTrip`;
- изменить `waiting_logist` обратно в `assigned`/`in_progress`;
- снять `resource_unavailable` без нового назначения логиста.

Причина `resource_unavailable` получает `resolvedAt` только когда логист
назначил этому заказу исправный борт, либо когда заказ отменён/завершён.

## События и уведомления

Для каждого возвращённого заказа сервер публикует `order.status_changed` или
`order.updated` с конечным состоянием `waiting_logist`. Отдельно создаётся
одно агрегированное событие `vehicle_breakdown_affected_orders` для логиста.
Водитель, сообщивший о поломке, не должен видеть свой старый рейс после
следующей синхронизации.

## Acceptance-проверка backend

1. Водитель начинает назначенный рейс и переводит его в
   `departed_to_pickup`.
2. Водитель выполняет `vehicle-problem` либо `vehicles/{id}/breakdown`.
3. Под логистом проверить в `GET /orders` и `GET /orders/{id}`:
   `waiting_logist`, пустые текущие назначение/борт/смена, `tripStage=null` и
   одну нерешённую `resource_unavailable` со snapshot прежнего борта и
   водителя.
4. Под водителем проверить, что закрытый рейс отсутствует в `GET /orders`.
5. Завершить ремонт, снова начать смену на том же борту и проверить, что
   прежний заказ не появился у водителя автоматически.
6. Логист назначает этот заказ на исправный борт. Только после этого заказ
   исчезает из очереди, `resource_unavailable.resolvedAt` заполняется, а новый
   водитель получает новый `DriverTrip`.
7. Повторить исходный breakdown с тем же `Idempotency-Key`: не появляются
   дополнительные history, attention reason или push-события.
