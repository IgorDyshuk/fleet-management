# Backend contract: snapshot отказа водителя от срочного заказа

## Зачем это нужно

На mobile у логиста есть детальная страница заказа с блоком `Потребує уваги`.
Когда водитель не принял срочный заказ, логист должен видеть не только факт
проблемы, но и кто именно не принял заказ, какой борт был назначен в той
попытке и почему заказ вернулся в очередь.

После отказа или таймаута заказ уже возвращается в `waiting_logist`, а поля
текущего назначения (`assignedVehicle`, `activeShift`, `currentDriver`) могут
быть очищены или заменены следующим назначением. Поэтому frontend не может
надёжно брать эти данные из текущего состояния заказа. Backend должен сохранить
immutable snapshot именно той попытки назначения, которая завершилась отказом
или таймаутом.

## Где frontend читает данные

Mobile читает данные из:

```ts
order.attentionReasons[].details
```

Нужный active `attentionReason` должен быть в `LogistOrder.attentionReasons`
и, желательно, также в `primaryAttentionReason`, если backend его возвращает.

Frontend не парсит `summary` и не ищет там имя водителя или борт. `summary`
остаётся резервным человекочитаемым текстом для истории/логов.

## Сценарии

### 1. Водитель явно отказался от срочного заказа

Когда водитель нажимает отказ в:

```http
POST /api/v1/driver/trips/{tripId}/reject
```

backend должен:

1. Закрыть pending driver trip / assignment.
2. Вернуть заказ в очередь логиста.
3. Создать active attention reason:

```ts
code: 'driver_rejected'
source: 'driver'
resolvedAt: null
```

4. В `details` сохранить snapshot водителя, борта и причину отказа.

Пример:

```json
{
  "code": "driver_rejected",
  "source": "driver",
  "summary": "Водій відмовився: Не встигаю за часом",
  "details": {
    "driverId": "driver-uuid",
    "driverName": "Олег Петренко",
    "driverRejectionReason": "cannot_arrive_on_time",
    "driverComment": null,
    "vehicleId": "vehicle-uuid",
    "vehicleBoardNumber": "Борт 04",
    "vehicleModel": "Mercedes-Benz Sprinter",
    "vehiclePlateNumber": "AA 4404 КХ"
  },
  "resolvedAt": null,
  "resolvedBy": null
}
```

### 2. Водитель не ответил до таймаута

Когда истекает окно подтверждения или логист/mobile вызывает:

```http
POST /api/v1/logist/orders/{id}/assignments/timeout
```

backend должен:

1. Закрыть pending assignment со статусом `timed_out`.
2. Вернуть заказ в очередь логиста.
3. Создать active attention reason:

```ts
code: 'driver_confirmation_timeout'
source: 'system'
resolvedAt: null
```

4. В `details` сохранить snapshot водителя и борта из pending assignment.

Пример:

```json
{
  "code": "driver_confirmation_timeout",
  "source": "system",
  "summary": "Водій не підтвердив готовність протягом 5 хвилин",
  "details": {
    "confirmationWindowSeconds": 300,
    "driverId": "driver-uuid",
    "driverName": "Олег Петренко",
    "vehicleId": "vehicle-uuid",
    "vehicleBoardNumber": "Борт 04",
    "vehicleModel": "Mercedes-Benz Sprinter",
    "vehiclePlateNumber": "AA 4404 КХ"
  },
  "resolvedAt": null,
  "resolvedBy": null
}
```

## Поля `details`

### Для `driver_rejected`

```ts
type DriverRejectedDetails = {
  driverId: string | null;
  driverName: string | null;
  driverRejectionReason:
    | 'cannot_arrive_on_time'
    | 'order_conditions_mismatch'
    | 'driver_unavailable'
    | 'vehicle_problem'
    | 'other';
  driverComment: string | null;
  vehicleId: string | null;
  vehicleBoardNumber: string | null;
  vehicleModel: string | null;
  vehiclePlateNumber: string | null;
};
```

### Для `driver_confirmation_timeout`

```ts
type DriverConfirmationTimeoutDetails = {
  confirmationWindowSeconds: number;
  driverId: string | null;
  driverName: string | null;
  vehicleId: string | null;
  vehicleBoardNumber: string | null;
  vehicleModel: string | null;
  vehiclePlateNumber: string | null;
};
```

## Допустимые причины отказа

Frontend сейчас отображает такие значения:

```ts
cannot_arrive_on_time        // Не встигаю за часом
order_conditions_mismatch    // Умови замовлення не підходять
driver_unavailable           // Не можу виконати зараз
vehicle_problem              // Проблема з бортом
other                        // Інша причина
```

Если `driverRejectionReason = 'other'`, backend должен сохранить
`driverComment`, если водитель его ввёл.

Legacy `cannot_complete` можно оставить только для чтения старых данных, но в
новых отказах его лучше не создавать.

## Важные правила

1. Snapshot нужно сохранять до очистки `assignedVehicle`, `activeShift`,
   `currentDriver` или замены assignment.
2. `vehicleModel` должен быть реальной моделью борта, например
   `Mercedes-Benz Sprinter`, а не классом заказа `VIP` / `standard`.
3. Если реальной модели нет, всё равно нужно заполнить минимум:
   `vehicleId`, `vehicleBoardNumber` и/или `vehiclePlateNumber`.
4. `driverName` должен быть отображаемым именем водителя на момент отказа.
5. После возврата заказа в очередь эти данные должны оставаться в
   `attentionReasons[].details` до разрешения причины новым назначением.
6. При повторной выдаче заказа другому борту старый snapshot не должен
   переписываться новым текущим бортом.

## Ожидаемый ответ для логиста

После отказа/таймаута при запросе:

```http
GET /api/v1/logist/orders/{id}
```

или в ответе mutation, если она возвращает `LogistOrder`, frontend ожидает:

```json
{
  "status": "waiting_logist",
  "workflowStatus": "queue",
  "assignedVehicle": null,
  "activeShift": null,
  "attentionReasons": [
    {
      "code": "driver_rejected",
      "source": "driver",
      "details": {
        "driverId": "driver-uuid",
        "driverName": "Олег Петренко",
        "driverRejectionReason": "cannot_arrive_on_time",
        "driverComment": null,
        "vehicleId": "vehicle-uuid",
        "vehicleBoardNumber": "Борт 04",
        "vehicleModel": "Mercedes-Benz Sprinter",
        "vehiclePlateNumber": "AA 4404 КХ"
      },
      "resolvedAt": null,
      "resolvedBy": null
    }
  ]
}
```

## Как это будет отображаться на mobile

Mobile покажет отдельный блок:

```text
Водій не прийняв термінове замовлення
Потрібно врахувати причину відмови та обрати інший доступний борт.

ПОПЕРЕДНЄ ПРИЗНАЧЕННЯ
Борт  Mercedes-Benz Sprinter
Водій Олег Петренко
Причина відмови: Не встигаю за часом
```

Для timeout:

```text
Водій не підтвердив готовність
...
Причина відмови: Час на відповідь минув
```

## Acceptance criteria для backend

1. После явного отказа водителя заказ возвращается в очередь логиста и имеет
   active `attentionReason.code = 'driver_rejected'`.
2. `driver_rejected.details` содержит `driverId`, `driverName`,
   `driverRejectionReason`, `driverComment`, `vehicleId`,
   `vehicleBoardNumber`, `vehicleModel`, `vehiclePlateNumber`.
3. После таймаута заказ возвращается в очередь логиста и имеет active
   `attentionReason.code = 'driver_confirmation_timeout'`.
4. `driver_confirmation_timeout.details` содержит `confirmationWindowSeconds`,
   `driverId`, `driverName`, `vehicleId`, `vehicleBoardNumber`,
   `vehicleModel`, `vehiclePlateNumber`.
5. Данные в `details` остаются snapshot прошлого назначения и не меняются при
   следующем назначении другого борта.
6. `summary` может быть любым человекочитаемым текстом, но frontend не должен
   зависеть от него для отображения водителя/борта/причины.
7. OpenAPI желательно уточнить отдельными схемами для `AttentionReason.details`,
   потому что сейчас `details` описан как свободный object и контракт не
   гарантирует эти поля.

