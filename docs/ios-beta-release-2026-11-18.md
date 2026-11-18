# iOS Beta 0.2.0 (3) — 18 ноября 2026

## Состав

- Ветка сборки: `main`, commit `313c37e`.
- Перенесены все изменения `develop` до `0f685a6`, включая принятую логику
  полного удаления сотрудника в mock/shared_mock/HTTP.
- Backend в `build.beta.env`: `https://3bdd-91-141-99-12.ngrok-free.app`.
  Перед запуском `/docs` ответил HTTP 200; это проверка доступности,
  а не подтверждение всех функций backend.
- Версия приложения: `0.2.0`; remote iOS build number: `3`.
- Bundle ID: `ua.dp.rip.fleet.beta`, подпись под иконкой: `RIP Beta`.
- App Store Connect app ID: `6834042677`.

## Проверки перед выпуском

- После переноса develop: mobile 869/869, API-client 57/57,
  typecheck и lint успешно. Полный mobile-набор повторно прошёл вне sandbox:
  shared mock требует локального порта; timing-тест нестабилен под нагрузкой.
- После изменения версии: тест Beta-конфигурации прошёл, resolved Expo config
  подтвердил `0.2.0`, Beta bundle ID и короткое название; `git diff --check` чистый.
- В EAS preview нет переменных, подменяющих значения профиля Beta.

## EAS

- [Сборка](https://expo.dev/accounts/igordyshuk/projects/project-fleet/builds/c0a9d688-3066-4678-b4d5-4d237f5120f6).
- [Отправка](https://expo.dev/accounts/igordyshuk/projects/project-fleet/submissions/f9feb402-1b2d-420c-8320-bef155302e2b).
- Автоотправка с `--what-to-test` отклонена тарифом: changelog submission
  доступен только Enterprise. Повторная сборка не запускалась.
- Отдельный submit без `APP_VARIANT=beta` не разрешил credentials для
  development bundle ID и завершился до создания отправки.
- Отправка той же сборки с `APP_VARIANT=beta` успешно запланирована.

Сборка успешно завершена (`FINISHED`), EAS Submit подтвердил успешную загрузку
в App Store Connect. Apple обрабатывает файл; завершение обработки Apple и
физическая приёмка новой версии ещё не подтверждены.
[Открыть TestFlight](https://appstoreconnect.apple.com/apps/6834042677/testflight/ios).

## Следующая ручная проверка

После появления `0.2.0 (3)` в TestFlight установить обновление поверх прежней
версии. Проверить доступ к новому backend, удаление сотрудника и отзыв доступа,
сохранность истории, push и отсутствие повторных in-app уведомлений.
Оставшиеся backend-ограничения удаления перечислены в
[итоге приёмки](user-account-deletion-completion-2026-11-18.md).
Этот выпуск не является публикацией в App Store или отправкой на App Review.
