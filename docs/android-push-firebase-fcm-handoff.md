# Android push: Firebase/FCM — контекст для нового чата

**Дата фиксации контекста:** 4 октября 2026 года
**Рекомендуемое название нового чата:** `Android Push — подключение Firebase/FCM и E2E-проверка`

## Готовое первое сообщение для нового чата

Скопировать следующий блок целиком в новый чат:

> Продолжи настройку и проверку Android push-уведомлений в проекте
> `/Users/igordyshuk/Programing/Projects/fleet-management`.
>
> Сначала прочитай полностью
> `docs/android-push-firebase-fcm-handoff.md`, затем
> `apps/fleet-mobile/AGENTS.md`, а перед изменением Expo-конфигурации сверься
> с точной документацией Expo SDK 57.
>
> Назови этот чат: «Android Push — подключение Firebase/FCM и E2E-проверка».
>
> Android notification channel и клиентская обработка push уже реализованы.
> Текущий блокер — отсутствующая Firebase/FCM-конфигурация: Android не может
> инициализировать `Default FirebaseApp`, поэтому Expo token не создаётся, а
> backend видит устройство как `pushStatus: unregistered`.
>
> Не переписывай готовую notification-архитектуру. Подключи предоставленный
> `google-services.json`, проверь FCM V1 credentials в Expo/EAS, пересобери
> Android development build и выполни полный backend → Expo → FCM → Android
> E2E-сценарий отмены назначенного/выполняемого заказа. Не добавляй приватный
> service-account JSON в Git. Сохраняй все существующие незакоммиченные
> изменения пользователя.

## 1. Цель следующей работы

Довести Android push до подтверждённого production-подобного сценария:

```text
Логист отменяет назначенный или выполняемый заказ
        ↓
backend сохраняет отмену и outbox event order_cancelled
        ↓
backend отправляет Expo message
        ↓
Expo Push Service передаёт сообщение в Firebase FCM
        ↓
Android показывает одно системное уведомление со звуком
        ↓
нажатие выполняет REST-resync и открывает безопасный экран водителя
```

## 2. Что уже реализовано на frontend

- Используется Expo SDK 57 и `expo-notifications`.
- Expo/EAS project ID задан и имеет формат UUID.
- Package Android: `com.igordyshuk.projectfleet`.
- Android channel ID: `fleet`.
- Канал создаётся с `HIGH` importance, вибрацией и системным звуком.
- Поле `sound: 'default'` удалено: Expo SDK 57 трактовал строку `default` как
  имя bundled custom sound и выводил ошибку
  `Custom sound 'default' not found in native app`.
- Добавлена одноразовая миграция ранее повреждённого канала. Она удаляет
  legacy-канал только при первом обнаружении `sound === 'custom'`, после чего
  сохраняет marker в SecureStore. Последующий пользовательский mute и
  выбранный пользователем ringtone не перезаписываются.
- Разрешение уведомлений, регистрация устройства, heartbeat, обновление token,
  обработка foreground/background response, дедупликация событий и REST-resync
  уже реализованы.
- В foreground системный баннер намеренно не дублирует существующий внутренний
  баннер. В background/terminated должен использоваться системный alert.

Основные файлы:

- `apps/fleet-mobile/src/state/PushNotificationsProvider.tsx`
- `apps/fleet-mobile/src/services/push/pushNotificationPreferences.ts`
- `apps/fleet-mobile/src/services/push/pushDeviceService.ts`
- `apps/fleet-mobile/src/components/PushNotificationSettingsCard.tsx`
- `apps/fleet-mobile/tests/inAppNotificationContracts.test.mjs`
- `docs/system-push-notifications.md`
- `docs/backend-push-event-delivery-contract.md`
- `docs/notification-verification-checklist.md`

После исправления Android channel уже проходили:

- notification contract tests: 10/10;
- полный mobile suite: 802/802;
- mobile `typecheck`;
- mobile `lint`;
- `git diff --check`;
- Android debug build.

Перед новой работой проверки следует запустить повторно, поскольку worktree
содержит и другие незакоммиченные задачи.

## 3. Что подтверждено непосредственно на Android

На emulator `ProjectFleet_API36` с Google Play Services проверено:

- приложение `com.igordyshuk.projectfleet` установлено;
- `POST_NOTIFICATIONS` выдан;
- канал `fleet` существует;
- имя канала: `Робочі події`;
- importance: `4` (`HIGH`);
- системный звук:
  `content://settings/system/notification_sound`;
- вибрация включена;
- предупреждение `Custom sound 'default' not found` исчезло.

Таким образом, проблема Android channel и стандартного звука уже исправлена.

## 4. Точный текущий блокер

После реального входа Test Driver 2 и начала смены на `AA 3333 AA`:

- приложение показало:
  `Дозвіл надано, але пристрій ще не підключено до доставки.`;
- повтор регистрации показал:
  `Не вдалося підключити доставку. Спробуйте ще раз.`;
- `/devices/{id}/heartbeat` вернул:
  `platform: android`, `isActive: true`, `pushStatus: unregistered`;
- Android startup log зафиксировал:

```text
Default FirebaseApp failed to initialize because no default options were found.
This usually means that com.google.gms:google-services was not applied to your gradle project.
FirebaseApp initialization unsuccessful
```

В репозитории на момент проверки отсутствуют:

- `apps/fleet-mobile/google-services.json`;
- `expo.android.googleServicesFile` в `apps/fleet-mobile/app.json`;
- сгенерированная нативная Google Services конфигурация.

Из-за этого `Notifications.getExpoPushTokenAsync({ projectId })` завершается
ошибкой, клиент не вызывает успешный `/devices/register`, а реальный E2E push
до Android начать невозможно.

Временная тестовая смена после диагностики завершена. `AA 3333 AA` освобождён.
Тестовое Android-устройство не удалялось: после исправления конфигурации оно
должно повторно зарегистрироваться с настоящим token.

## 5. Что должен подготовить владелец проекта

### 5.1. Firebase Android app

В Firebase Console создать проект или использовать существующий и добавить
Android app с **точным** package name:

```text
com.igordyshuk.projectfleet
```

Скачать клиентский файл `google-services.json`. Он должен содержать Android
client именно для указанного package. Файл передать в рабочее окружение и
разместить как:

```text
apps/fleet-mobile/google-services.json
```

### 5.2. FCM V1 service account

В Firebase Console открыть:

```text
Project settings → Service accounts → Generate new private key
```

Полученный service-account JSON является секретом. Его нельзя:

- добавлять в Git;
- хранить рядом с исходным кодом без необходимости;
- выводить в логи или документацию;
- путать с публичным клиентским `google-services.json`.

Ключ загрузить в Expo/EAS:

```text
expo.dev → project-fleet → Credentials → Android
→ com.igordyshuk.projectfleet
→ FCM V1 service account key
```

Либо использовать `eas credentials` и выбрать Android → production → Google
Service Account → FCM V1.

`project_number`/sender ID в `google-services.json` и загруженный в EAS
service account должны принадлежать одному Firebase-проекту.

Официальные инструкции:

- <https://docs.expo.dev/push-notifications/fcm-credentials/>
- <https://docs.expo.dev/versions/v57.0.0/sdk/notifications/>
- <https://firebase.google.com/docs/android/setup>

## 6. Изменения, которые должен выполнить новый чат

После получения `google-services.json`:

1. Проверить, что внутри файла есть client с
   `package_name = com.igordyshuk.projectfleet`.
2. Не выводить API keys и другие поля файла в ответах или логах.
3. Добавить в `apps/fleet-mobile/app.json`:

```json
{
  "expo": {
    "android": {
      "googleServicesFile": "./google-services.json"
    }
  }
}
```

4. Проверить правила репозитория относительно коммита клиентского
   `google-services.json`. Service-account JSON всегда должен оставаться вне
   Git и быть добавлен в `.gitignore`, если временно размещался в workspace.
5. Обновить native Android project штатным Expo SDK 57 workflow. Не вносить
   вручную несовместимые Gradle-правки, если config plugin корректно генерирует
   их сам.
6. Пересобрать development build с JDK Android Studio:

```bash
cd "/Users/igordyshuk/Programing/Projects/fleet-management" && \
JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" \
JAVA_TOOL_OPTIONS="--enable-native-access=ALL-UNNAMED" \
ANDROID_HOME="/Users/igordyshuk/Library/Android/sdk" \
ANDROID_SDK_ROOT="/Users/igordyshuk/Library/Android/sdk" \
PATH="/Applications/Android Studio.app/Contents/jbr/Contents/Home/bin:/Users/igordyshuk/Library/Android/sdk/emulator:/Users/igordyshuk/Library/Android/sdk/platform-tools:$PATH" \
npm --workspace @project-fleet/fleet-mobile run android
```

7. На чистом startup убедиться, что больше нет сообщения
   `Default FirebaseApp failed to initialize`.
8. Войти водителем, разрешить уведомления и проверить в UI:
   `Робочі сповіщення — Увімкнено для цього пристрою.`
9. Через server heartbeat подтвердить:
   `platform=android`, `isActive=true`, `pushStatus=registered`.

## 7. Backend-контекст, который уже проверен

Текущий staging URL на момент записи:

```text
https://202b-178-115-84-126.ngrok-free.app
```

Ngrok URL временный, поэтому перед новым тестом сверить актуальное значение с
`apps/fleet-mobile/.env.local` и доступностью `/openapi.json`.

Не сохранять тестовые пароли в документации. Использовать тестовые аккаунты,
предоставленные владельцем проекта в новом чате.

Black-box HTTP-проверка подтвердила:

- регистрацию device и heartbeat;
- активную смену с привязанным device ID;
- создание и назначение планового и срочного заказа;
- для срочного назначения backend вернул правильный `pushRecipient` с ID
  водителя и устройства;
- отмена закрывает order, assignment и driver trip;
- повтор той же отмены с тем же idempotency key не увеличивает version;
- отменённый заказ исчезает из operational-списков и появляется в архиве;
- history содержит отдельное событие
  `Логіст скасував замовлення`;
- временные смены и тестовые устройства после HTTP-проверки были очищены.

Открытый вопрос backend: публичный API не предоставляет outbox/delivery
диагностику, Expo ticket или receipt. Для планового назначения HTTP response
вернул `pushRecipient: null`, поэтому создание `planned_assignment_created`
также нужно подтвердить после появления реального token либо по backend-логам.

## 8. Обязательный Android E2E после исправления Firebase

### 8.1. Предварительная проверка

- emulator использует образ с Google Play Services;
- приложение пересобрано после добавления Firebase config;
- `POST_NOTIFICATIONS` выдан;
- DND выключен;
- media/notification volume включён;
- канал `fleet` использует системный звук;
- backend видит реальное устройство как `registered`.

### 8.2. Foreground

1. Войти водителем и начать смену на свободном борту.
2. Создать/назначить тестовый заказ.
3. Отменить его логистом при открытом приложении.
4. Проверить один внутренний баннер с номером заказа и указанием логиста.
5. Не ожидать второго OS banner и второго звука в foreground.

### 8.3. Background

1. Создать новый заказ и назначить его тому же водителю.
2. При необходимости принять срочное назначение и начать выполнение.
3. Свернуть приложение Home-кнопкой, не делать force-stop.
4. Отменить заказ логистом.
5. Не позднее ожидаемого server SLA проверить:
   - одно системное уведомление;
   - title `Замовлення скасовано`;
   - body с правильным публичным номером и текстом о логисте;
   - канал `fleet`;
   - стандартный системный звук и вибрацию;
   - отсутствие дублей.
6. Нажать уведомление и проверить REST-resync и безопасную навигацию.

### 8.4. Terminated

Повторить на отдельном заказе после полного закрытия приложения. Проверить
запуск по нажатию, восстановление сессии, resync и отсутствие отменённого
заказа среди активных задач.

### 8.5. Бизнес-регрессия

- уведомление получает только назначенный водитель;
- другой водитель уведомление не получает;
- завершение рейса не создаёт `order_cancelled`;
- неназначенная отмена не создаёт driver alert;
- повторная синхронизация не дублирует уведомление;
- после перезапуска отменённый заказ не возвращается;
- тестовые смены завершаются, временные заказы остаются только в разрешённой
  исторической записи.

## 9. Проверка Expo provider и backend delivery

Если Android token зарегистрирован, но системный push не приходит, для
конкретного public order number запросить у backend:

- outbox event `order_cancelled`;
- recipient user/device IDs;
- канонический payload;
- `channelId: fleet`;
- Expo ticket ID и ticket status;
- Expo receipt и receipt status;
- `last_error_code` и retry state;
- подтверждение совпадения FCM sender ID.

Ошибки интерпретировать так:

- `MismatchSenderId` — `google-services.json` и FCM V1 key относятся к разным
  Firebase-проектам;
- `InvalidCredentials` — неверный/отозванный FCM V1 key в Expo/EAS;
- `DeviceNotRegistered` — token устарел, backend должен его деактивировать;
- успешный ticket без receipt не является окончательным подтверждением
  доставки.

## 10. Критерий завершения

Работа считается завершённой, когда одновременно подтверждено:

- Firebase успешно инициализируется в Android build;
- приложение получает настоящий Expo token;
- backend хранит устройство как `registered`;
- foreground cancellation отображается ровно один раз внутри приложения;
- background cancellation создаёт один OS alert со звуком;
- terminated cancellation создаёт один OS alert со звуком;
- нажатие выполняет корректную role-safe навигацию;
- Expo ticket/receipt успешны либо сервер предоставляет эквивалентное
  проверяемое доказательство;
- нет `Custom sound 'default' not found`;
- нет `Default FirebaseApp failed to initialize`;
- mobile tests, `typecheck`, `lint` и `git diff --check` проходят;
- тестовые смены и другие временные активные данные очищены.

## 11. Ограничения безопасности и работы с репозиторием

- Не публиковать test credentials и push tokens.
- Не печатать содержимое service-account JSON.
- Не коммитить service-account JSON.
- Не удалять исторические backend events ради очистки теста.
- Не использовать `sound: 'default'` в Android channel.
- Не заменять Expo Push Service прямой FCM-интеграцией без отдельного
  архитектурного решения.
- Worktree содержит множество незакоммиченных изменений из R01–R10 и других
  задач. Перед редактированием выполнить `git status`, сохранять чужие
  изменения и не делать destructive reset/checkout.
