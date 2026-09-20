# Подключение iOS Simulator и Android Emulator

## Режимы приложения

- `mock` — данные только внутри одного приложения.
- `shared_mock` — один общий локальный сервер для нескольких Simulator.
- `http` — настоящий backend.

## Запуск Android Emulator и приложения

Из любого каталога выполни одну команду:

```bash
(cd "/Users/igordyshuk/Programing/Projects/fleet-management"; export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"; export JAVA_TOOL_OPTIONS="--enable-native-access=ALL-UNNAMED"; export ANDROID_HOME="/Users/igordyshuk/Library/Android/sdk"; export ANDROID_SDK_ROOT="$ANDROID_HOME"; export PATH="$JAVA_HOME/bin:$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"; if ! adb get-state >/dev/null 2>&1; then emulator -avd ProjectFleet_API36 >/tmp/projectfleet-android.log 2>&1 & fi; adb wait-for-device && npm --workspace @project-fleet/fleet-mobile run android)
```

Команда переходит в корень проекта, настраивает Java и Android SDK, использует
уже запущенный `ProjectFleet_API36` либо запускает его и затем собирает и
открывает приложение. Лог запуска Emulator сохраняется в
`/tmp/projectfleet-android.log`.

## Несколько Simulator на одном mock-сервере

Сначала в `apps/fleet-mobile/.env.local` должен быть выбран общий mock:

```dotenv
EXPO_PUBLIC_API_MODE=shared_mock
EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:4010
EXPO_PUBLIC_API_TIMEOUT_MS=15000
```

### Terminal 1 — общий mock-сервер

```bash
cd /Users/igordyshuk/Programing/Projects/fleet-management
npm run mock:server
```

Оставь это окно открытым. После строки `Shared Fleet mock server` не должно
появиться новое приглашение `%`: если оно появилось, сервер уже остановлен.

### Terminal 2 — Metro и приложение

```bash
cd /Users/igordyshuk/Programing/Projects/fleet-management
npm run dev:mobile -- --clear --dev-client
```

Дождись строки `Metro waiting`. В этом же окне нажми `Shift+I`, выбери первый
iPhone Simulator. Нажми `Shift+I` ещё раз и выбери второй. Повтори для всех
нужных Simulator.

Не запускай несколько Metro: один Metro и один `shared_mock` обслуживают все
Simulator.

## Несколько Simulator на HTTP backend

В `.env.local` укажи:

```dotenv
EXPO_PUBLIC_API_MODE=http
EXPO_PUBLIC_API_BASE_URL=https://адрес-backend
EXPO_PUBLIC_API_TIMEOUT_MS=15000
```

`npm run mock:server` в HTTP-режиме не нужен. Останови предыдущий Metro через
`Ctrl+C`, затем выполни только команду из Terminal 2 и подключи нужные
Simulator через `Shift+I`.

## После смены режима

1. Останови Metro через `Ctrl+C`.
2. Измени `apps/fleet-mobile/.env.local`.
3. Для `shared_mock` запусти Terminal 1.
4. Запусти Terminal 2 с `--clear --dev-client`.
