# Postman: автоматическая приёмка удаления сотрудника

Коллекция `user-deletion.postman_collection.json` выполняется целиком, по порядку,
в Postman Collection Runner или Newman. Это live API-тесты, не mock и не UI.
Используются только новые тестовые workers, борт и заказ. Включены реальные
изменения backend; запускать в согласованной тестовой среде.

## Запуск в Postman

1. Импортировать коллекцию и `user-deletion.postman_environment.example.json`.
2. В локальном environment заполнить `baseUrl`, `adminLogin`, `adminPassword`.
   Admin должен завершить onboarding. Credentials держать в локальных значениях;
   не публиковать environment и не экспортировать runtime tokens.
3. Установить `allowTestData=true`, выбрав согласованную тестовую среду.
4. Запустить **всю коллекцию**, одну iteration, без ручной подстановки target ID.
   Коллекция сама сохраняет ID созданных сущностей и ограничивает mutations ими.
5. Проверить failed/skipped assertions и оставшиеся fixtures. Нельзя считать
   отсутствие запросов успешной проверкой: при отсутствии prerequisite они
   пропускаются, а run фиксирует script error.

## Запуск Newman без изменений зависимостей проекта

Использован runner Newman 6 (точная версия зафиксирована в отчёте прогона).
Официальная инструкция:
[Install and run Newman](https://learning.postman.com/docs/reference/newman-cli/installing-running-newman).

```sh
npm install --prefix /private/tmp/fleet-newman newman --no-audit --no-fund
NODE_PATH=/private/tmp/fleet-newman/node_modules node docs/postman/run-user-deletion.cjs --environment /private/tmp/fleet-local.postman_environment.json --report /private/tmp/fleet-deletion-report.json
```

Environment-файл создать из примера и заполнить локально. Не добавлять его
в git. Пароль не передавать аргументом CLI. Wrapper сохраняет только HTTP
statuses, business codes, requestIds, fixture IDs и результаты assertions.
Он не сохраняет request/response bodies, headers, environment или tokens.
Полный стандартный JSON-report Newman для auth-прогона может содержать секреты;
не публиковать его вместо этого сокращённого отчёта.

## Что проверяется

- Создание, первый вход и удаление driver/logist/dispatcher.
- Отказ на delete для каждой из трёх не-admin ролей.
- Закреплённый автомобиль без смены; активная смена; незавершённое назначение
  (последние блокеры могут сосуществовать — это не изолированный DB-кейс).
- Изменение version и отказ устаревшей команды.
- Два одновременных delete с одним ключом, последующий replay с тем же результатом,
  changed payload с прежним ключом и новый ключ для удалённого ID.
- Исчезновение из people/detail; старые access/refresh tokens; два устройства driver;
  прежний постоянный пароль; pending first-login challenge.
- Phone/email reuse с новым ID; удаление inactive worker и очистка test workers.

Для назначения и отмены тестового заказа создаётся отдельный helper logist.
Admin не получает новых прав на эти команды. Helper тоже удаляется в конце.
Состояние live test-ресурсов фиксируется по ID в сокращённом отчёте.

## Что остаётся после прогона

Успешный прогон удаляет всех созданных workers, включая helper и replacements,
отменяет тестовый заказ и завершает тестовую смену. Audit сохраняется.
Заказ остаётся в статусе cancelled. Борт деактивируется; если сервер разрешает
удаление — удаляется, если отвечает `VEHICLE_HAS_HISTORY` — остаётся inactive
с историей смен. Это штатная защита, её нельзя обходить ради cleanup.

При ошибке или прерывании возможны оставшиеся fixtures: использовать IDs отчёта
для отдельной разрешённой очистки. Коллекция не ищет и не удаляет старые
пользовательские данные по похожему имени. Промежуточные наладочные прогоны
также сохраняют audit и могут оставить inactive test vehicles.

## Границы

API-тест не доказывает отрисовку экранов, очистку локального UI-кэша, доставку
реальных push, внутренний DB rollback или сохранность после restart/смены реплики.
Не выполняются опасные negative-delete запросы по существующим admin/self ID.
Нужны отдельные изолированные backend-тесты для admin-target и cross-tenant RBAC,
гонок delete/start-shift/assign и блокера unfinished work без активной смены.
Сохранность исполнителя/финансов после успешного удаления проверена владельцем
отдельно на симуляторах; эта коллекция не создаёт completed order.

Текст admin journal оставлен без изменений по решению владельца. Его корректную
подпись нельзя считать проверенной API-тестом или заменять локальным событием.

## Результат текущего backend

На 18 ноября 2026 полного зелёного run нет: 193/194 assertions прошли,
категория `unfinished_work` в ответе отсутствует при назначенном test order.
Подробности и requestIds — в
[отчёте](../user-account-deletion-postman-acceptance-2026-11-18.md).
Не выключать failed assertion ради зелёного результата.
