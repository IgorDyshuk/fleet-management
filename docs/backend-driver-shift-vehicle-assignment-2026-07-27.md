# Связь водителя и борта во время смены

## Зачем нужна доработка

В мобильном приложении водитель может начать смену на выбранном борту и затем выйти из аккаунта, не завершая смену. В этот период администратор должен видеть одновременно:

- что борт находится в смене;
- какой именно водитель закреплён за этим бортом.

Сейчас сервер переводит борт в `in_use`, но не всегда синхронизирует `assignedDriver`. Из-за этого в админке виден статус «У зміні», но нет имени водителя.

Ниже описана целевая серверная логика. Закрепление водителя для этого сценария является частью жизненного цикла активной смены, а не самостоятельным состоянием frontend.

## Единое правило

Пока у борта есть активная смена, он должен быть закреплён за водителем этой смены.

```ts
activeShift !== null
  => status === 'in_use'
  => assignedDriver === {
       id: activeShift.driverId,
       fullName: activeShift.driver.fullName,
     };
```

После окончательного завершения смены закрепление, созданное для этой смены, должно быть снято:

```ts
activeShift === null
  => assignedDriver === null;
```

Для обычного активного борта без смены итоговое состояние:

```ts
status === 'available';
assignedDriver === null;
activeShift === null;
```

## 1. Начало смены

Метод:

```text
POST /api/v1/shifts/start
```

Текущий body сохраняется:

```ts
{
  vehicleId: string;
  deviceId: string;
  confirmPhysicalKeys: boolean;
  expectedVehicleVersion: number;
}
```

### Что сервер должен сделать атомарно

В одной транзакции:

1. Проверить, что авторизованный пользователь имеет роль `driver` и активен.
2. Проверить `expectedVehicleVersion`.
3. Проверить, что у водителя нет другой активной смены.
4. Проверить, что борт активен, исправен и свободен:
   - `isActive = true`;
   - `status = 'available'`;
   - `activeShift = null`.
5. Создать активную смену.
6. Обновить борт:
   - `status = 'in_use'`;
   - `activeShift` указывает на созданную смену;
   - `assignedDriver` указывает на текущего водителя;
   - увеличить `Vehicle.version`.
7. Вернуть созданную смену и актуальный борт.

### Ответ

В `data.vehicle` обязательно вернуть:

```ts
{
  id: string;
  name: string;
  registrationNumber: string;
  serviceClass: 'standard' | 'vip';
  status: 'in_use';
  isActive: true;
  assignedDriver: {
    id: string;
    fullName: string;
  };
  activeShift: {
    id: string;
    startedAt: string;
  };
  version: number;
  createdAt: string;
  updatedAt: string;
}
```

Те же актуальные `assignedDriver` и `activeShift` должны возвращаться через:

- `GET /api/v1/vehicles`;
- `GET /api/v1/vehicles/{id}`;
- `GET /api/v1/shifts/current` в объекте `shift.vehicle`, если он возвращается.

## 2. Выход из аккаунта с сохранением смены

Метод:

```text
POST /api/v1/auth/logout
```

Body для этого сценария:

```ts
{
  activeShiftHandling: 'preserve';
  expectedActiveShiftId: string;
}
```

### Требуемое поведение

Logout должен завершить только auth-сессию. Он не должен:

- завершать смену;
- менять `Vehicle.status`;
- очищать `Vehicle.activeShift`;
- очищать `Vehicle.assignedDriver`;
- менять `Vehicle.version`.

После такого выхода водитель при следующем входе получает ту же смену через `GET /api/v1/shifts/current`, а администратор продолжает видеть:

```ts
status: 'in_use';
assignedDriver: { id, fullName };
activeShift: { id, startedAt };
```

Успешный logout должен возвращать:

```ts
{
  data: {
    loggedOut: true;
    activeShiftPreserved: true;
    activeShiftId: string;
  };
  meta: { requestId: string };
}
```

Если передан ID не текущей активной смены, вернуть `409` с понятным кодом, например `ACTIVE_SHIFT_VERSION_CONFLICT` или `ACTIVE_SHIFT_MISMATCH`.

## 3. Обычное завершение смены

Метод:

```text
POST /api/v1/shifts/{id}/end
```

Body:

```ts
{
  expectedShiftVersion: number;
  reason?: string;
}
```

### Что сервер должен сделать атомарно

В одной транзакции:

1. Проверить, что смена активна и принадлежит текущему водителю.
2. Проверить `expectedShiftVersion`.
3. Проверить бизнес-ограничения по незавершённым рейсам.
4. Завершить смену.
5. Очистить у её борта:
   - `activeShift = null`;
   - `assignedDriver = null`.
6. Если борт не находится в ремонте и не деактивирован, установить:
   - `status = 'available'`;
   - `isActive = true`.
7. Увеличить `Vehicle.version`.

Таким образом, после завершения смены борт свободен, а водитель больше не закреплён за ним.

## 4. Завершение смены и выход из аккаунта

Метод:

```text
POST /api/v1/shifts/current/end-and-logout
```

Он должен применять ту же атомарную логику, что и обычное завершение смены:

- завершить смену;
- очистить `activeShift`;
- очистить `assignedDriver`;
- сделать доступный исправный борт `available`;
- затем отозвать текущую auth-сессию.

## 5. Принудительное завершение и поломка

Правило очистки закрепления относится ко всем сценариям, которые окончательно закрывают активную смену.

### Принудительное завершение

```text
POST /api/v1/shifts/{id}/force-end
```

После закрытия смены:

- `activeShift = null`;
- `assignedDriver = null`;
- статус борта определяется утверждённым сценарием force-end, но борт не может остаться `in_use` без активной смены.

### Поломка во время смены

Если команда поломки закрывает смену, она должна атомарно установить:

```ts
activeShift: null;
assignedDriver: null;
status: 'maintenance';
isActive: true;
```

При этом создаётся запись ремонта согласно уже согласованному контракту ремонта.

## 6. Инварианты, которые нужно защитить на сервере

1. `status = 'in_use'` невозможен без `activeShift`.
2. Активная смена невозможна без `assignedDriver`.
3. `assignedDriver.id` активной смены должен совпадать с `shift.driverId`.
4. Борт в `available` не может иметь `activeShift`.
5. Борт в `maintenance` или `inactive` не может иметь `activeShift`.
6. После окончательного завершения смены `assignedDriver` должен быть `null`.
7. Logout с `activeShiftHandling='preserve'` не меняет ни одно поле борта или смены.
8. Обычный `PATCH /api/v1/vehicles/{id}` не должен обходить эти правила.
9. Frontend не рассчитывает новую версию самостоятельно — сервер возвращает актуальные DTO.

## 7. Идемпотентность и конкуренция

Для `start`, `end`, `force-end`, `end-and-logout` и команд поломки:

- обязателен `Idempotency-Key` там, где он предусмотрен контрактом;
- проверка версии и изменение смены/борта выполняются в одной транзакции;
- повтор одинаковой команды с тем же ключом не создаёт вторую смену и не увеличивает версию повторно;
- устаревшая версия возвращает `409` и `error.code = VERSION_CONFLICT`;
- два водителя не могут одновременно начать смену на одном борту;
- один водитель не может иметь две активные смены.

## 8. Acceptance-тесты backend

Нужно добавить интеграционные тесты минимум для следующих сценариев.

### A. Старт смены

1. Водитель начинает смену на свободном борту.
2. Проверить новую смену.
3. Проверить `Vehicle.status = 'in_use'`.
4. Проверить `Vehicle.activeShift`.
5. Проверить `Vehicle.assignedDriver.id = driver.id` и корректный `fullName`.
6. Проверить это же через list и detail Vehicles.

### B. Logout с сохранением смены

1. Водитель с активной сменой вызывает logout с `preserve`.
2. Проверить, что logout успешен и `activeShiftPreserved = true`.
3. Проверить, что борт остался `in_use`.
4. Проверить, что `assignedDriver` не очищен.
5. Повторно войти тем же водителем.
6. Проверить `GET /shifts/current` и тот же борт.

### C. Обычное завершение смены

1. Водитель завершает смену без блокирующих рейсов.
2. Проверить завершённую смену.
3. Проверить `activeShift = null`.
4. Проверить `assignedDriver = null`.
5. Проверить `status = 'available'`.
6. Проверить, что борт снова доступен для начала новой смены.

### D. Поломка и force-end

1. Закрыть активную смену через поломку или force-end.
2. Проверить, что `assignedDriver` очищен.
3. Проверить отсутствие `activeShift`.
4. Проверить итоговый операционный статус борта.

## Что frontend сделает после доработки

Дополнительная логика в экранах не потребуется. Мобильная админка уже показывает `assignedDriver`, а водительский экран обновляет данные после команд смены. После обновления staging Swagger и тестового сервера нужно провести HTTP-проверку сценариев A–D.
