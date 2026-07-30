# Vehicles API: финальная правка перед HTTP-интеграцией

## Статус

По актуальному Swagger staging API от 27.07.2026 модуль Vehicles почти полностью приведён к согласованной модели мобильной админки.

Уже присутствуют:

- единый `Vehicle` с `name`, `registrationNumber`, `serviceClass`, `status`, `isActive`, `assignedDriver`, `activeShift`, `version`, `createdAt`, `updatedAt`;
- класс обслуживания `standard | vip`;
- операционные статусы `available | in_use | maintenance | inactive`;
- создание, чтение, редактирование и удаление борта;
- закрепление и снятие закрепления водителя;
- начало ремонта с причиной и завершение ремонта;
- активация и деактивация;
- история смен и история ремонта;
- `expectedVersion` и обязательный `Idempotency-Key` для изменяющих команд.

Это позволяет frontend начать реализацию `HttpAdminVehiclesService`.

## Обязательная правка

### Некорректный response у activate и deactivate

В Swagger у двух методов сейчас описан response, относящийся к пользователям:

```text
POST /api/v1/vehicles/{id}/activate
POST /api/v1/vehicles/{id}/deactivate
```

В `data` указаны поля вида:

```ts
{
  user: Worker;
  sessionsRevoked: number;
  activeShiftId: string | null;
}
```

Это не соответствует Vehicle API и не может использоваться мобильным приложением.

### Что должно возвращаться

Оба метода должны возвращать тот же полный актуальный `Vehicle`, что и create, update, assign driver и maintenance-команды:

```ts
{
  data: {
    id: string;
    name: string;
    registrationNumber: string;
    serviceClass: 'standard' | 'vip';
    status: 'available' | 'in_use' | 'maintenance' | 'inactive';
    isActive: boolean;
    assignedDriver: {
      id: string;
      fullName: string;
    } | null;
    activeShift: {
      id: string;
      startedAt: string;
    } | null;
    version: number;
    createdAt: string;
    updatedAt: string;
  };
  meta: {
    requestId: string;
  };
}
```

После исправления необходимо обновить одновременно:

1. Фактический response backend.
2. OpenAPI/Swagger schema и example response.
3. Интеграционные тесты этих двух методов.

## Требуемая бизнес-логика

### `POST /vehicles/{id}/deactivate`

Request:

```ts
{
  expectedVersion: number;
}
```

Требования:

- обязателен `Idempotency-Key`;
- при активной смене команда запрещена;
- водитель не снимается автоматически;
- итог: `isActive=false`, `status='inactive'`;
- `version` увеличивается backend;
- возвращается полный `Vehicle`.

### `POST /vehicles/{id}/activate`

Request:

```ts
{
  expectedVersion: number;
}
```

Требования:

- обязателен `Idempotency-Key`;
- команда доступна только неактивному борту;
- водитель сохраняется;
- новая смена не создаётся;
- итог: `isActive=true`, `status='available'`;
- `version` увеличивается backend;
- возвращается полный `Vehicle`.

## Что frontend подключит после правки

После корректного response для activate/deactivate можно подключить весь текущий административный модуль «Борти»:

- список и страницу конкретного борта;
- создание и редактирование;
- отображение класса `Стандартний` / `VIP`;
- назначение и снятие закрепления водителя;
- перевод в ремонт с указанием причины;
- завершение ремонта и возврат в исправное состояние;
- активацию, деактивацию и безопасное удаление;
- историю смен и ремонтов.

Для ремонта frontend будет использовать только специальные команды:

```text
POST /api/v1/vehicles/{id}/maintenance/start
POST /api/v1/vehicles/{id}/maintenance/complete
```

Обычный `PATCH /vehicles/{id}` не должен принимать `status`: это правильно, так как ремонт должен создавать и закрывать запись истории ремонта атомарно.

## Проверка перед передачей на frontend

Нужно выполнить тесты с admin-токеном:

1. Создать борт и проверить полный `Vehicle` в ответе.
2. Назначить и снять водителя, проверить сохранение `status` и актуальной `version`.
3. Начать ремонт с причиной, затем завершить его и проверить историю ремонта.
4. Деактивировать свободный борт и убедиться, что response содержит `Vehicle` со `status='inactive'`.
5. Активировать этот борт и убедиться, что response содержит `Vehicle` со `status='available'`.
6. Проверить запрет deactivate, assign/remove driver и maintenance при активной смене.
7. Проверить запрет начала смены для `maintenance` и `inactive`.
8. Повторить одну изменяющую команду с тем же `Idempotency-Key` и убедиться, что нет второго эффекта.
9. Отправить устаревший `expectedVersion` и убедиться в ответе `409 VERSION_CONFLICT`.
10. Проверить, что driver, logist и dispatcher не получают доступ к admin-командам согласно утверждённой RBAC-политике.

## Итог

Нужно исправить response contract у `activate` и `deactivate`, затем подтвердить его тестами. После этого Vehicles API можно передавать frontend для полноценного HTTP-подключения административного раздела «Борти».
