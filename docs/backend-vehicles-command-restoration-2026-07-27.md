# Vehicles API: восстановление команд для мобильной админки

## Почему нужна доработка

По актуальному Swagger staging API от 27.07.2026 в модуле Vehicles остались только:

- `GET /api/v1/vehicles`;
- `POST /api/v1/vehicles`;
- `GET /api/v1/vehicles/{id}`;
- `PATCH /api/v1/vehicles/{id}`;
- `DELETE /api/v1/vehicles/{id}`.

В Swagger отсутствуют команды назначения водителя, ремонта, деактивации и возврата в работу, а также истории смен и ремонтов. Мобильный frontend не может безопасно подключить следующие этапы без этих методов: нельзя заменять их обычным `PATCH`, выдуманными URL или локальным изменением статуса.

Нужно вернуть перечисленные ниже endpoints в фактический staging backend, OpenAPI/Swagger и интеграционные тесты.

## Общие правила для всех изменяющих команд

Для всех методов ниже обязательны:

- Bearer auth;
- доступ только роли `admin`;
- заголовок `Idempotency-Key`;
- `expectedVersion` в body;
- атомарная проверка версии и изменение данных в одной транзакции;
- при устаревшей версии — `409` с `error.code = VERSION_CONFLICT`;
- при повторе того же `Idempotency-Key` и того же body — возврат исходного результата без второго бизнес-эффекта;
- при повторе ключа с другим body — понятный `409` конфликт идемпотентности;
- полный актуальный `Vehicle` в успешном ответе всех команд, кроме удаления.

Единый ответ Vehicle:

```ts
{
  data: {
    id: string;
    name: string;
    registrationNumber: string;
    serviceClass: 'standard' | 'vip';
    status: 'available' | 'in_use' | 'maintenance' | 'inactive';
    isActive: boolean;
    assignedDriver: { id: string; fullName: string } | null;
    activeShift: { id: string; startedAt: string } | null;
    version: number;
    createdAt: string;
    updatedAt: string;
  };
  meta: { requestId: string };
}
```

Backend самостоятельно увеличивает `version`. Frontend не вычисляет `version + 1`.

## 1. Закрепление водителя

### Назначить водителя

```text
PUT /api/v1/vehicles/{id}/assigned-driver
```

Body:

```ts
{
  driverId: string;
  expectedVersion: number;
}
```

### Снять закрепление

```text
DELETE /api/v1/vehicles/{id}/assigned-driver
```

Body:

```ts
{
  expectedVersion: number;
}
```

Правила:

- назначать можно только активного пользователя с ролью `driver`;
- закрепление водителя не начинает смену и не меняет `status` на `in_use`;
- борт с активной сменой нельзя переназначать или снимать с водителя;
- неактивный борт нельзя назначить водителю;
- снятие закрепления не удаляет пользователя и не завершает смену;
- оба метода возвращают полный актуальный `Vehicle`.

## 2. Начало ремонта

```text
POST /api/v1/vehicles/{id}/maintenance/start
```

Body:

```ts
{
  expectedVersion: number;
  reasonCode:
    | 'engine'
    | 'transmission'
    | 'tire'
    | 'electrical'
    | 'accident'
    | 'other';
  comment?: string;
}
```

Правила:

- метод доступен только активному борту без активной смены;
- если `reasonCode = 'other'`, непустой `comment` обязателен;
- команда в одной транзакции создаёт одну открытую запись ремонта и устанавливает:
  - `status = 'maintenance'`;
  - `isActive = true`;
  - новую `version`;
- закреплённый водитель сохраняется;
- если борт уже на ремонте, нужно вернуть бизнес-ошибку, например `VEHICLE_IN_MAINTENANCE`;
- обычный `PATCH /api/v1/vehicles/{id}` не должен принимать поле `status` и не должен обходить обязательную причину ремонта.

## 3. Завершение ремонта

```text
POST /api/v1/vehicles/{id}/maintenance/complete
```

Body:

```ts
{
  expectedVersion: number;
}
```

Правила:

- это единственный способ вернуть борт из `maintenance` в рабочее состояние;
- команда доступна только активному борту в состоянии `maintenance` без активной смены;
- в одной транзакции она закрывает открытую запись ремонта (`completedAt`) и устанавливает:
  - `status = 'available'`;
  - `isActive = true`;
  - новую `version`;
- закреплённый водитель сохраняется;
- не нужно создавать новую смену;
- если открытой записи ремонта нет или борт не на ремонте, вернуть бизнес-ошибку, например `VEHICLE_NOT_IN_MAINTENANCE`.

## 4. История ремонтов

```text
GET /api/v1/vehicles/{id}/maintenance-history
```

Успешный ответ:

```ts
{
  data: Array<{
    id: string;
    description: string;
    startedAt: string;
    completedAt: string | null;
    status: 'open' | 'completed';
  }>;
  meta: { requestId: string };
}
```

Требования:

- новые записи возвращаются первыми;
- открытая запись имеет `status='open'` и `completedAt=null`;
- `description` должен содержать человекочитаемую причину; для `other` также комментарий;
- endpoint нужен для строки «Причина ремонту» на странице конкретного борта и будущего отображения истории;
- на карточках общего списка причина ремонта не показывается.

## 5. История смен

```text
GET /api/v1/vehicles/{id}/shifts
```

Успешный ответ:

```ts
{
  data: Array<{
    id: string;
    driver: { id: string; fullName: string };
    startedAt: string;
    endedAt: string | null;
    status: 'active' | 'completed' | 'force_ended';
  }>;
  meta: { requestId: string };
}
```

Новые записи должны быть первыми. `driver.id` обязан совпадать с id Worker API.

## 6. Деактивация и возврат в работу

### Деактивировать

```text
POST /api/v1/vehicles/{id}/deactivate
```

Body:

```ts
{ expectedVersion: number }
```

Результат:

- `isActive = false`;
- `status = 'inactive'`;
- водитель сохраняется;
- активная смена отсутствует;
- возвращается полный `Vehicle`.

Запретить деактивацию, если есть активная смена.

### Вернуть в работу

```text
POST /api/v1/vehicles/{id}/activate
```

Body:

```ts
{ expectedVersion: number }
```

Результат:

- `isActive = true`;
- `status = 'available'`;
- водитель сохраняется;
- новая смена не создаётся;
- возвращается полный `Vehicle`.

## 7. Безопасное удаление

Оставить:

```text
DELETE /api/v1/vehicles/{id}
```

Body:

```ts
{ expectedVersion: number }
```

Ответ:

```ts
{
  data: { id: string; deleted: true };
  meta: { requestId: string };
}
```

Удаление допускается только для ошибочно созданного неактивного борта без активной смены. Если backend дополнительно запрещает удаление при закреплённом водителе, истории смен или истории ремонтов — это нужно чётко зафиксировать в Swagger через `409` коды, чтобы frontend мог показать понятное сообщение.

Рекомендуемые коды:

- `VEHICLE_MUST_BE_INACTIVE_TO_DELETE`;
- `VEHICLE_HAS_ACTIVE_SHIFT`;
- `VEHICLE_HAS_ASSIGNED_DRIVER`;
- `VEHICLE_HAS_HISTORY`.

## Обязательные инварианты

1. `isActive=false` означает только `status='inactive'`.
2. `activeShift !== null` означает только `status='in_use'`.
3. `available`, `maintenance` и `inactive` не могут иметь `activeShift`.
4. На борту со статусом `maintenance` или `inactive` нельзя начать новую смену.
5. Назначение водителя не создаёт смену.
6. Ремонт не снимает закреплённого водителя.
7. Деактивация не снимает закреплённого водителя.
8. `serviceClass` (`standard | vip`) не является статусом и не влияет на ремонт, смену или доступность.

## Что проверить перед передачей frontend

1. Все перечисленные пути присутствуют в Swagger и реально отвечают на staging.
2. Все мутации требуют `Idempotency-Key` и `expectedVersion`.
3. Начало ремонта создаёт открытую запись и переводит борт в `maintenance` одним действием.
4. Завершение ремонта закрывает именно открытую запись и переводит борт в `available` одним действием.
5. Обычный PATCH не принимает `status`.
6. Устаревшая версия даёт `409 VERSION_CONFLICT` без частичного изменения.
7. Повтор того же ключа не создаёт второй ремонт, вторую запись истории или второе изменение версии.
8. Назначение и снятие водителя возвращают полный Vehicle и не меняют статус без смены.
9. Deactivate и activate возвращают полный Vehicle, а не DTO пользователя или неполный объект.
10. Неавторизованные роли получают `403` на административные команды.

## Порядок frontend-подключения после обновления сервера

1. Ремонт: `maintenance/start`, причина, история и `maintenance/complete`.
2. Lifecycle: deactivate, activate и delete.
3. Проверка полного HTTP-сценария на iOS и Android.
