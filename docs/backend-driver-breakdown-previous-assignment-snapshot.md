# Backend: snapshot предыдущего назначения при поломке борта водителем

**Статус:** обязательный HTTP-контракт для реализации и staging-проверки.
**Область:** возврат не начатых заказов в очередь после того, как водитель
перевёл борт в ремонт из активной смены.
**Связанные документы:**
[`backend-breakdown-unstarted-assignments-fix.md`](backend-breakdown-unstarted-assignments-fix.md),
[`backend-vehicle-breakdown-future-orders-contract.md`](backend-vehicle-breakdown-future-orders-contract.md),
[`backend-logist-implementation.md`](backend-logist-implementation.md).

## 1. Цель

Когда водитель сообщает о поломке, сервер завершает смену, переводит борт в
`maintenance` / `repair` и возвращает все не начатые заказы этого борта в
`waiting_logist`. К моменту чтения заказа его текущие `assignedVehicle` и
`activeVehicleShift` уже должны быть `null`.

Это правильно для текущего состояния, но не должно стирать операционный
контекст. Логисту нужно понимать, **какой борт стал недоступен и кто был
водителем в смене в момент поломки**. Эти значения являются историческим
snapshot, а не текущим назначением.

## 2. Граница правила

Правило обязательно для команды, которую выполняет водитель из активной смены:

```http
POST /api/v1/driver/trips/{tripId}/vehicle-problem
```

Если API поддерживает отдельную водительскую команду поломки смены, например
`POST /api/v1/driver/shifts/{shiftId}/breakdown`, она должна вызывать тот же
внутренний use case.

Прямой перевод борта в ремонт из другой роли может использовать тот же
механизм освобождения заказов. В таком случае snapshot водителя остаётся
данными активной смены, а инициатором возврата является другая роль.

Не применять правило к простому отказу водителя от срочного заказа. Для него
остаётся `driver_rejected` или `driver_confirmation_timeout` с блоком
«Попереднє призначення». Поломка — техническая причина `resource_unavailable`.

## 3. Термины

| Термин | Значение |
| --- | --- |
| Текущий водитель | Водитель активной смены борта непосредственно до поломки. |
| Инициатор возврата | Actor, чья команда вызвала поломку и освобождение заказа. При водительской команде это обычно тот же водитель, но их нельзя отождествлять в контракте. |
| Snapshot | Неизменяемые значения, записанные до очистки назначений. Они не меняются при последующей смене водителя, ремонте или новом назначении. |
| Освобождённый заказ | Заказ данного борта, который ещё не начал фактическое выполнение и поэтому вернулся в `waiting_logist`. |

## 4. Серверный алгоритм

Обе водительские команды должны вызывать один transactional use case. Нельзя
реализовывать разные частичные алгоритмы для `vehicle-problem` и прямой
поломки смены.

В одной database transaction сервер обязан:

1. Проверить аутентификацию водителя, принадлежность `tripId` активной смене,
   права, `expectedVersion` и Idempotency-Key.
2. Заблокировать борт, активную смену и все ещё не начатые назначения этого
   борта от параллельного изменения.
3. До любых очисток собрать `previousAssignmentSnapshot` для каждого
   затронутого заказа из борта и активной смены.
4. Сохранить ремонтную запись и перевести борт в `maintenance` / `repair`.
5. Завершить смену с `endReason = breakdown`.
6. Для каждого освобождённого заказа закрыть старое assignment, очистить
   текущую проекцию, перевести заказ в `waiting_logist`, создать или обновить
   активную `resource_unavailable`, увеличить версию и записать историю.
7. Записать audit и outbox-события в той же transaction.
8. Commit только после успешного выполнения всех пунктов. Любая ошибка должна
   откатить борт, смену, назначения, attention reasons, audit и outbox.

После шага 6 нельзя получать имя водителя из `order.activeVehicleShift`:
оно уже очищено. Единственный источник для detail-контекста — snapshot из
шага 3.

## 5. Какие заказы освобождаются

Выбирать нужно все назначения сломанного борта, которые ещё не начали
исполнение. Не фильтровать только по приоритету или времени подачи.

В типичной модели это:

```text
assignment.vehicle_id = brokenVehicleId
AND order.status = 'assigned'
AND assignment.status IN ('scheduled', 'pending_driver', 'confirmed')
AND trip_stage IN ('not_started', 'assigned', 'pending_driver')
```

Срочный подтверждённый заказ (`confirmed`) обязательно освобождается, если
фактический рейс не начат. Просроченное время подачи не оставляет заказ на
неисправном борту; он возвращается с `resource_unavailable` и, если применимо,
с отдельной `pickup_overdue`.

Не освобождать автоматически:

- заказ в `in_progress` или на этапе движения;
- `completed` и `cancelled`;
- заказ другого борта.

## 6. Контракт `resource_unavailable.details`

Для каждого освобождённого заказа сервер обязан записать и вернуть в
management-проекции следующие плоские поля:

```json
{
  "breakdownReason": "accident",
  "vehicleId": "vehicle-uuid",
  "vehicleBoardNumber": "Cadillac",
  "vehicleModel": "Cadillac Escalade",
  "vehiclePlateNumber": "AA 3333 AA",
  "driverId": "driver-uuid",
  "driverName": "Олег Петренко",
  "releasedById": "driver-uuid",
  "releasedByName": "Олег Петренко",
  "releasedByRole": "driver"
}
```

| Поле | Обязательность | Правило |
| --- | --- | --- |
| `breakdownReason` | Да | Утверждённый код причины: `engine`, `wheel`, `accident`, `electrical` или `other`. |
| `vehicleId` | Да | Постоянный ID прежнего борта. |
| `vehicleBoardNumber` | Да | Безопасное отображаемое название борта на момент поломки. |
| `vehicleModel` | Нет | Модель борта, если она существует в доменной модели. |
| `vehiclePlateNumber` | Нет | Регистрационный номер, если он существует. |
| `driverId` | Нет | ID водителя активной смены на момент snapshot. `null`, если активной смены/водителя нет. |
| `driverName` | Нет | Отображаемое имя того же водителя. `null`, если водителя нет. |
| `releasedById` | Да | Actor команды, вызвавшей возврат заказа. |
| `releasedByName` | Да | Отображаемое имя actor. |
| `releasedByRole` | Да | `driver`, `logist`, `admin` или `system`. |

`driverName` и `releasedByName` не заменяют друг друга. При водительской
поломке они часто совпадают. При ремонте, который фиксирует логист или
администратор, `driverName` остаётся водителем прошлой смены, а `releasedBy*`
показывает инициатора операции.

Если `driverId` отсутствует, `driverName` тоже должен быть `null`; не
подставлять «неизвестный водитель» и не извлекать имя из более новой смены.

## 7. HTTP-проекции

После commit оба endpoint’а должны возвращать одинаковую актуальную
management-проекцию:

```http
GET /api/v1/orders
GET /api/v1/orders/{orderId}
```

Минимальный фрагмент освобождённого заказа:

```json
{
  "id": "order-uuid",
  "status": "waiting_logist",
  "assignedVehicle": null,
  "activeVehicleShift": null,
  "assignment": null,
  "tripStage": null,
  "attentionReasons": [
    {
      "code": "resource_unavailable",
      "source": "system",
      "resolvedAt": null,
      "details": {
        "breakdownReason": "accident",
        "vehicleId": "vehicle-uuid",
        "vehicleBoardNumber": "Cadillac",
        "vehicleModel": "Cadillac Escalade",
        "vehiclePlateNumber": "AA 3333 AA",
        "driverId": "driver-uuid",
        "driverName": "Олег Петренко",
        "releasedById": "driver-uuid",
        "releasedByName": "Олег Петренко",
        "releasedByRole": "driver"
      }
    }
  ]
}
```

Это не восстанавливает старое назначение. `assignedVehicle`,
`activeVehicleShift` и `assignment` остаются `null`; snapshot доступен только
в контексте причины внимания и истории.

## 8. UI-семантика, которую поддерживает контракт

Для `resource_unavailable` mobile detail показывает технический блок
«Недоступний борт на момент поломки»:

- борт — всегда;
- причина неисправности — всегда;
- «Водій зміни» — только при непустом `driverName`;
- инициатор ремонта относится к истории заказа и истории борта, а не обязан
  занимать место на карточке внимания.

Для `driver_rejected` и `driver_confirmation_timeout` остаётся отдельный блок
«Попереднє призначення». Не заменять техническую поломку отказом водителя и не
создавать `driver_rejected`, если водитель сообщил именно о неисправности.

## 9. История, audit и события

История каждого освобождённого заказа должна содержать отдельную запись о
снятии назначения из-за недоступности ресурса с actor и snapshot борта.
История борта/ремонта содержит инициатора ремонта и причину.

После commit сервер публикует:

- один `order.updated` или `order.status_changed` для каждого освобождённого
  заказа;
- `resource_unavailable` как `refresh_only`, без отдельного alert на каждый
  заказ;
- одно агрегированное `vehicle_breakdown_affected_orders` для incident
  поломки согласно правилам push-доставки.

Повтор outbox не создаёт новый snapshot и не меняет существующий.

## 10. Безопасность и видимость

Snapshot доступен только management-проекциям ролей, которым уже разрешены
детали заказа: logist, dispatcher и admin. Водительская проекция не получает
`attentionReasons.details` с данным контекстом, если она не нужна для его
собственного безопасного рабочего сценария.

В snapshot и alert нельзя передавать данные клиента, адреса, телефон,
комментарии диспетчера, `clientPrice`, выплаты или остаток компании.

## 11. Idempotency и конкуренция

- Один Idempotency-Key создаёт один incident ремонта, один набор snapshots и
  один набор order/history/outbox effects.
- Replay возвращает исходный ответ без повторной очистки или новой attention
  reason.
- Параллельное назначение на этот борт блокируется transactional lock либо
  получает обычную бизнес-ошибку после перевода борта в ремонт.
- `VERSION_CONFLICT` не меняет ни борт, ни смену, ни заказ.

## 12. Обязательные backend integration-тесты

1. Водитель сообщает о поломке: не начатый срочный и плановый заказы возвращены
   в `waiting_logist`; в обоих `details.driverName` содержит водителя активной
   смены.
2. У освобождённого заказа `assignedVehicle`, `activeVehicleShift`, assignment
   и `tripStage` очищены, но snapshot борта и водителя сохранён.
3. Поломку фиксирует логист/администратор при существующей смене: `driverName`
   относится к прошлой смене, а `releasedBy*` — к инициатору команды.
4. Нет активной смены: поля борта есть, `driverId` и `driverName` равны `null`.
5. `GET /orders` и `GET /orders/{id}` возвращают одинаковые значения details.
6. Заказ в `in_progress`, завершённый заказ и заказ другого борта не меняются.
7. Повтор с тем же Idempotency-Key не создаёт второй history record, attention
   reason, outbox event или другой snapshot.
8. Ошибка на любом шаге полностью откатывает ремонт, смену и возврат заказов.
9. Role-safe driver endpoint не раскрывает management snapshot или финансовые
   поля.

## 13. Staging acceptance

1. Начать смену водителя на борту Cadillac.
2. Назначить на него не начатый срочный и не начатый плановый заказ.
3. Водитель выполняет `vehicle-problem` с причиной `accident`.
4. Проверить оба `GET /orders` и `GET /orders/{id}` под логистом:
   `waiting_logist`, пустое текущее назначение и `resource_unavailable.details`
   с Cadillac и именем водителя смены.
5. Открыть заказ в mobile: имя водителя не заменяется на «Не вказано».
6. Повторить исходный HTTP-запрос с тем же Idempotency-Key и убедиться, что
   количество attention/history/outbox записей не изменилось.

## 14. Критерий готовности

Функция готова, когда после любой поломки, инициированной водителем, каждый
освобождённый заказ содержит неизменяемый безопасный snapshot предыдущего
борта и водителя, а текущее назначение остаётся полностью снятым.
