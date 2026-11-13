# R.I.P Fleet — выпуск Beta и Production

Дата: 13 ноября 2026 года. Статус: актуальные решения владельца проекта.

## 1. Принятое решение

Apple Developer и Google Play Console оформляются на физическое лицо заказчика.
Владелец аккаунтов — заказчик. Индивидуальный Apple Developer уже активен;
готовность Google Play Console в рамках этого документа не подтверждена.

Постоянный канал iOS — **Unlisted App в App Store**: установка по прямой ссылке,
обновления через App Store. Apple Business Manager, Custom App и Miradore в
текущий план не входят. Для сотрудников не требуется установка MDM-профиля.

Android Production распространяется через Google Play. Прямая раздача APK
не является основным каналом постоянной эксплуатации.

Этот документ заменяет прежние решения о Developer Organization и финальной
цепочке Custom App → Apple Business Manager → Miradore в старых документах и
планах. Исторические документы не подтверждают актуальный способ выпуска.
Индивидуальное членство и канал распространения — разные решения; выбор
Unlisted сделан явно, а не вызван техническим запретом на Custom Apps.

## 2. Два отдельных приложения

| Назначение | Имя | Bundle ID / Android package | Данные | Доставка |
| --- | --- | --- | --- | --- |
| Beta | R.I.P Fleet Beta | `ua.dp.rip.fleet.beta` | Staging API и тестовая БД | iOS TestFlight; Android Internal/Closed Testing |
| Production | R.I.P Fleet | `ua.dp.rip.fleet` | Production API и рабочая БД | iOS Unlisted App; Android Google Play Production |

Одна кодовая база; разные идентификаторы, окружения и регистрации устройств.
Оба приложения могут стоять на одном телефоне. Beta-бинарник не переключается
на Production: проверенный код пересобирается с production-конфигурацией.
Тестовая БД не становится рабочей автоматически.

Production identifier пока является согласованным планом, а не доказательством
созданных App ID, store records или рабочего production profile.

## 3. Текущее подтверждённое состояние

По настройкам репозитория и результатам пользователя в этом чате:

- `app.config.js` выбирает Beta через `APP_VARIANT=beta`; локальный development
  сохраняет существующую идентичность.
- `eas.json` содержит profiles `development` и `beta`; production отсутствует.
- Beta использует `environment=preview`, `distribution=store`, HTTP API и
  удалённое увеличение build number/versionCode.
- Beta App ID зарегистрирован в Apple Developer с Push Notifications.
- App Store Connect: R.I.P Fleet Beta, Apple ID `6834042677`.
- Distribution Certificate и активный provisioning profile созданы.
- APNs key привязан к Beta; API key с ролью App Manager настроен для EAS Submit.
- Версия `0.1.0`, build `1` успешно собрана, загружена и обработана Apple.
- Пользователь установил приложение из TestFlight; это не подтверждает приёмку
  HTTP-сценариев или сквозной доставки уведомлений.
- EAS project: `@igordyshuk/project-fleet`. Это аккаунт разработчика;
  управление Expo/EAS и credentials нужно учесть при передаче заказчику.
- Android Firebase/FCM и выпуск Google Play требуют отдельной актуальной проверки.

Секреты, пароли, приватные ключи и тестовые credentials в документацию не помещаются.

## 4. Первая техническая Beta и перенос backend

Для первой технической проверки заказчик разрешил временный HTTPS ngrok API,
заданный в Beta profile. Backend и туннель должны работать во время тестирования;
при смене адреса установленная сборка не узнает новый URL автоматически.
Эта схема не принимается как готовая production-инфраструктура.

Следующее обновление Beta:

1. Развернуть постоянный staging backend и БД, HTTPS, health checks и logging.
2. Определить перенос тестовых данных и аккаунтов. Для сохранения сессий отдельно
   проверить настройки авторизации; при необходимости предусмотреть повторный вход.
3. Заменить Beta API URL, увеличить номер сборки и загрузить обновление TestFlight.
4. Обновить приложение поверх установленного, проверить данные, login и push.
5. Включить согласованную правку подписи под иконкой iOS: `RIP Beta`, сохранив
   полное название `R.I.P Fleet Beta` в TestFlight. Правка ещё не реализована.

Backend migration и mobile release — разные операции; изменение URL не переносит БД.

## 5. Приёмка Core MVP до GPS

Сначала стабилизировать Beta без GPS. Проверить на реальных устройствах:

- вход всех ролей, первый вход, restore/refresh, logout, отзыв сессий;
- users/vehicles, shifts, orders, назначения, выполнение, отмены и поломки;
- financial visibility и role-safe доступ, история и конфликты версий;
- network errors, повторный запуск и восстановление актуальных данных;
- push в foreground/background/закрытом приложении, звук, отсутствие дублей,
  переходы по нажатию, запрет разрешений и смену пользователя;
- установку и обновление через магазины, отсутствие mock в release-сборке.

Действуют [матрица уведомлений](system-push-notifications.md) и
[notification checklist](notification-verification-checklist.md).
Наличие APNs credentials не доказывает backend → Expo → APNs delivery.

После исправлений зафиксировать принятую версию commit/tag и результаты приёмки.
Только затем создать production-ветку от принятой версии. Имя ветки выбрать при
создании; существование ветки сейчас не предполагается.

## 6. Подготовка Production

1. Подготовить отдельные production backend и рабочую БД: HTTPS, migrations,
   резервное копирование с проверкой восстановления, logs и monitoring.
2. Добавить production variant/profile, идентификатор `ua.dp.rip.fleet`, отдельный
   URL, signing и регистрацию push-устройств. Исключить mock и staging URL.
3. Создать Production App ID и отдельную карточку R.I.P Fleet в App Store Connect.
4. Подготовить privacy policy, support URL/contact, скриншоты, возрастной рейтинг,
   сведения о собираемых данных и export compliance по фактической реализации.
5. Предоставить Apple рабочие review accounts нужных ролей и пошаговые инструкции.
   Backend должен быть доступен весь период review; реальные клиентские данные
   не использовать как демонстрационные.
6. Собрать Production из принятого кода, проверить через TestFlight на физическом
   iPhone и выполнить актуальные автоматические проверки.

При Individual membership продавцом в App Store указывается юридическое имя
физического лица. Название приложения может оставаться R.I.P Fleet.

## 7. iOS Production: App Review и Unlisted request

Unlisted — полноценный App Store release. Это не тестовый канал и не обход review.
Приложения в состоянии Beta/prerelease для Unlisted не принимаются.

1. Для новой Production-карточки использовать Public distribution как исходную
   настройку, не Private/Custom App.
2. Выбрать ручной выпуск версии, чтобы согласовать момент запуска и не выпустить
   её публично автоматически до решения по Unlisted.
3. Отправить готовую production-версию на App Review. В Review Notes указать, что
   приложение предназначено для Unlisted distribution.
4. После отправки на App Review подать отдельный запрос Unlisted через форму Apple.
   Не требуется сначала реально публиковать приложение в публичном поиске.
5. Объяснить аудиторию: сотрудники конкретного бюро — driver, logist, dispatcher,
   admin; аккаунты выдаёт администратор; установка на личные устройства; продукт
   не предназначен для широкой аудитории.
6. Ответить на вопросы Apple. App Review и согласование канала — отдельные решения;
   сроки и одобрение не гарантированы.
7. Проверить статус Unlisted в Pricing and Availability и одобрение версии перед
   её выпуском. После выпуска проверить установку по выданной ссылке.

Unlisted не отображается в поиске, категориях и рекомендациях. Любой получивший
ссылку может скачать приложение. Будущие версии сохраняют Unlisted distribution.
Источник: [Apple — Unlisted app distribution](https://developer.apple.com/support/unlisted-app-distribution/).

## 8. Доступ сотрудников и обновления

Сотрудник получает ссылку → устанавливает из App Store → входит в рабочий аккаунт.
Ссылка не заменяет auth. Блокировка сотрудника и отзыв сессий выполняются backend.
Без MDM компания не управляет удалением приложения с личного телефона.

Обновления проходят через App Store; автообновления зависят от настроек устройства.
Нельзя рассчитывать на одновременное обновление всех сотрудников. Backend должен
поддерживать предыдущие ещё используемые версии; обязательное обновление вводить
только отдельным согласованным механизмом.

Beta остаётся в TestFlight. Сборка имеет ограниченный срок доступности; не использовать
TestFlight как постоянную замену Production. Внутренние тестировщики имеют доступ
App Store Connect; обычных сотрудников приглашать во внешние группы после Beta review.

## 9. Android

Beta: Firebase client для точного Beta package, FCM V1 credentials в EAS,
подписанный AAB и Google Play Internal/Closed Testing. Затем отдельный Production
package, production backend, Play App Signing и Google Play Production.

Для новых personal accounts Google требует closed test конкретного публикуемого
приложения: не менее 12 opted-in тестировщиков непрерывно 14 дней, затем запрос
production access. Internal Testing не заменяет это условие. Тестирование отдельного
Beta package не считать выполнением требования для Production package: для него
нужно отдельно выполнить требования, показанные Play Console.
Источник: [Google — personal account testing](https://support.google.com/googleplay/android-developer/answer/14151465).

Перед Android release повторно проверить действующие target API, native library
compatibility, permissions, Data safety, privacy policy и reviewer access.

## 10. GPS после первого стабильного релиза

После выпуска Core Production GPS разрабатывается в Beta и staging. Добавить
разрешения, background tracking, серверный контракт, privacy declarations и
полевые проверки батареи, связи и жизненного цикла смены. Production продолжает
работать без незавершённого GPS.

Следующая поставка: проверенные изменения Beta → production-ветка → release build
→ review магазинов → обновление стабильного приложения. Не переносить всю Beta
автоматически, если в ней остаются незавершённые функции.

## 11. Критерий первого Production release

- [ ] Core Beta принята и зафиксирована версия.
- [ ] Production API/БД готовы, backup/recovery проверены.
- [ ] Production identifiers/profile/signing и push проверены.
- [ ] Установка, обновление и сквозные рабочие сценарии проверены на устройствах.
- [ ] iOS App Review и Unlisted request одобрены; ссылка проверена.
- [ ] Android выполнил требования personal account и получил production access.
- [ ] У заказчика есть доступы, инструкции выпуска, поддержки и продления сервисов.

Техническая памятка текущей Beta: [mobile-beta-release.md](mobile-beta-release.md).
Этот план описывает решения и будущие проверки, а не утверждает их выполнение.
