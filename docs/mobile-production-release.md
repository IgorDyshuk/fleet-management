# Выпуск мобильных приложений

Одна кодовая база; ветка develop — разработка, main — проверенные выпуски. Ветка сама не выбирает окружение: его определяет профиль EAS.

| Профиль | Приложение | ID | EAS environment |
| --- | --- | --- | --- |
| beta | R.I.P Fleet Beta | ua.dp.rip.fleet.beta | preview |
| production | RIP Fleet | ua.dp.rip.fleet | production |

Иконка общая. Production пока 0.2.0; перед передачей заказчику согласовать переход на 1.0.0. Номера сборок EAS ведёт удалённо с autoIncrement.

## Перед сборкой

1. Проверить git status, diff и тесты изменённых сценариев. Сохранить относящиеся к выпуску изменения; перенести проверенную версию в main без чужих изменений.
2. В apps/fleet-mobile проверить eas.json и app.config.js. Production API — https://fleet-169-58-244-14.sslip.io, без /api/v1. Для смены адреса обновить также защиту и её тесты.
3. Проверить переменные обоих EAS-проектов, включая account scope. При вызове CLI задать APP_VARIANT и переменные соответствующего профиля из eas.json до вычисления конфигурации. Не использовать env локального веба для Production.
4. Выполнить node --test apps/fleet-mobile/tests/release-config.test.mjs из корня и npm run lint --workspace=@project-fleet/fleet-mobile.
5. Проверить действительность credentials в EAS. Закрытые ключи и keystore остаются вне Git; Firebase client JSON включены в репозиторий.

## Сборка и установка

Только по отдельной команде Игоря из apps/fleet-mobile: eas build --profile production --platform ios (или android). Для Beta — --profile beta. Сохранить Git SHA, build ID, версию и номер сборки.

Android AAB Игорь загружает вручную в Google Play ua.dp.rip.fleet. EAS Submit Android не настраиваем. Для iOS назначение — App Store Connect 6850082911; существующий ASC API-ключ той же Apple-команды назначен Production в EAS. Фактическую загрузку ещё проверить.

Проверить на физических телефонах совместную установку, правильный backend, разделение сессий и уведомлений. Сначала проверить уведомления на текущих данных. Затем отдельно согласовать резервную копию и очистку backend для полной проверки с нуля. Установленные сборки не меняют API при редактировании eas.json: нужен новый выпуск.

Веб и материалы публичного выпуска готовятся отдельно. После передачи заказчику обновления сохраняют его данные; очистку рабочей базы не выполнять.

## iOS с автоматической загрузкой

Из корня репозитория: `npm run build:production:ios --workspace=@project-fleet/fleet-mobile`. Команда запускает новую Production-сборку и после успешной сборки передаёт её в App Store Connect / TestFlight (6850082911). Публичный выпуск не выполняется. Обычная команда eas build без auto-submit автоматическую загрузку не включает. Запускать только из проверенного чистого checkout main. Android по-прежнему загружается вручную.
