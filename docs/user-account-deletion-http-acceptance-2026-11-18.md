# HTTP-интеграция удаления сотрудника — 18 ноября 2026

Ветка mobile: `develop`. Backend: `https://3bdd-91-141-99-12.ngrok-free.app`.
Документ разделяет проверенный HTTP-контракт, реализацию mobile и результаты
реального прогона. Это не подтверждение внутренних транзакций backend.

Последующая приёмка после исправления backend: успешное удаление подтверждено
владельцем в Simulator и автоматическим Postman/Newman-прогоном. Результаты
и оставшееся расхождение unfinished_work — в
[актуальном отчёте](user-account-deletion-postman-acceptance-2026-11-18.md).
Ниже раздел о 500 описывает первоначальный прогон, а не текущий результат.
Текущий `.env.local` уже использует HTTP и новый URL (настроен пользователем);
эта задача его не меняла. Указание shared_mock ниже — состояние прежнего этапа.

## Подключение mobile

- `HttpAdminUsersService.deleteUser`: `POST /api/v1/users/{id}/delete`,
  `{expectedVersion}`, исходный `Idempotency-Key` из hook, authenticated transport.
- Capability включена только в admin HTTP scope. Logist adapter отклоняет прямой
  вызов до сети; UI и серверные права остаются отдельными уровнями защиты.
- Проверяются ID и дата результата. Нет оптимистического удаления, нового ключа
  внутри adapter, автоматического повторного DELETE или подмены деактивацией.
- Серверные blocker/version/permission errors проходят без потери code/details.
  Существующий hook перечитывает detail после VERSION_CONFLICT; ошибки действия
  показываются уведомлением. Существующее подтверждение и single-flight сохранены.
- Удаление не создаёт локальное событие-дубликат: источник journal — сервер.
- `HttpOrdersService` читает immutable `completion` в list/detail. Поля `name`
  и `registrationNumber` борта преобразуются в mobile display DTO. При отсутствии
  или повреждении optional snapshot исполнитель не подставляется из текущей смены.
- HTTP auth предоставляет foreground access check через `/me`: раз в 15 секунд
  и при resume существующим AuthProvider. Проверка не запускается в background,
  параллельные poll-вызовы исключены. Это интервал клиента, не server SLA.
- USER_DELETED не вызывает refresh/replay protected request. Причина сохраняется
  после неудачного refresh и cold restore; monitor очищает session/challenge.
  Сетевой сбой не считается удалением. Ошибка старого check/refresh не очищает
  сессию нового входа. Pending first-login challenge очищается при USER_DELETED.
- Без сети мгновенный выход не гарантируется; сервер обязан блокировать доступ
  независимо от poll. В first-login HTTP user ещё неизвестен: удаление challenge
  обнаруживается при отправке команды завершения первого входа.

## Проверка опубликованного OpenAPI

Прочитан `/openapi.json` 18 ноября 2026:

- endpoint удаления существует, Bearer security указан;
- `Idempotency-Key` и `DeleteUserDto.expectedVersion` обязательны;
- ответ 200 — envelope `data: {userId, deletedAt}`, `meta.requestId`;
- объявлены ErrorEnvelope responses для 400/401/403/404/409 и других ошибок;
- completion есть в Order/DispatcherOrder/DriverOrder/LogistOrder, включая
  driver, shiftId и vehicle snapshot;
- конкретные USER_DELETED/USER_DELETION_BLOCKED не перечислены в OpenAPI;
  корректность этих codes проверяется отдельно реальными командами;
- expectedVersion описан как number/minimum=1; желательно уточнить в schema
  `integer`, поскольку mobile принимает только целую положительную версию.

## Реальная проверка backend

Выполнены вход предоставленным тестовым admin, чтение worker list (7 записей)
и чтение первой страницы заказов (50 записей, 18 completion snapshots).
Токены и пароли в документ не записываются. Числа отражают момент прогона,
не полный размер серверного архива.

После отдельного явного разрешения владельца выполнен реальный прогон на новом
тестовом driver. Права non-admin (403), stale version (409), обязательный ключ
(400), обязательная версия (422) и неизвестный ID (404) проверены.
Удаление свободного active driver возвращает 500 INTERNAL_ERROR; serial repeat
и удаление после деактивации дают ту же ошибку. Прогон остальных ролей остановлен.
Тестовый ID остался inactive, все его сессии неактивны после отдельной деактивации.
Существующие сотрудники и заказы не изменялись. Кнопка удаления остаётся доступной
по прямому указанию владельца, несмотря на незавершённую backend-приёмку.

Точные шаги, target ID, requestId, текущее состояние и критерии повторной проверки:
[backend-user-deletion-internal-error-2026-11-18.md](backend-user-deletion-internal-error-2026-11-18.md).

Поэтому фактические USER_DELETED/USER_DELETION_BLOCKED, parallel replay,
contact reuse, server-side revoke и сохранность истории после удаления пока
**не проверены на этом backend**. Локальные тесты не заменяют эти результаты.

## Автоматические проверки

- Mobile suite: 869/869.
- API-client suite: 57/57.
- Целевой прогон HTTP users/orders, deletion/shared server, transport и auth:
  131/131 (входит в полные suite, не дополнительное число уникальных тестов).
- Typecheck mobile и api-client прошёл; mobile lint без предупреждений.
- Тесты проверяют route/body/key, scope guard, validation результата, сохранение
  backend errors, historical executor, отсутствие fallback на текущую смену,
  очистку доступа/challenge, cold restore и позднюю ошибку после нового входа.

## Что требует отдельного подтверждения

Read-only OpenAPI и client tests не доказывают внутренние DB transactions,
межрепличные гонки, durable idempotency после restart, rollback, push outbox,
полноту contact cleanup, tenant isolation и отсутствие cascade delete.
Backend должен предоставить B01–B22 из
[ТЗ](backend-user-account-deletion-implementation.md).
Нужны также UI-прогон HTTP на двух устройствах и реальные проверки push.

При переключении приложения используются:

```dotenv
EXPO_PUBLIC_API_MODE=http
EXPO_PUBLIC_API_BASE_URL=https://3bdd-91-141-99-12.ngrok-free.app
```

Текущий локальный shared mock не сбрасывать ради HTTP-приёмки. Режим и URL
локального запуска/сборки проверять явно; release/native конфигурация этой
задачей не меняется. Если backend URL меняется, обновлять runtime env нужного
окружения, а не hardcode в сервисах.

В этом изменении `.env.local` не менялся: локальное приложение остаётся
в `shared_mock`. Native UI HTTP и поведение двух реальных устройств пока
не проверялись; два клиентских контекста в локальных tests — отдельный уровень.
