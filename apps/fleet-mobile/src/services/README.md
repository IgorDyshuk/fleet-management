# Services

Интеграции с устройством и backend отделяются от экранов:

- `api` — авторизованные HTTP/WebSocket-запросы через `@project-fleet/api-client`;
- `notifications` — регистрация push-токена и обработка уведомлений;
- `location` — разрешения, foreground/background GPS и отправка координат;
- `storage` — безопасное хранение токенов и локального состояния.

Для платформенных различий используются файлы `.ios.ts`, `.android.ts` и общий
интерфейс. GPS и push не должны быть размазаны по компонентам экранов.

## Auth HTTP integration

Второй этап подключает только login и проверку текущего пользователя:

- `EXPO_PUBLIC_API_MODE=mock` остаётся режимом по умолчанию и не обращается к
  staging;
- `EXPO_PUBLIC_API_MODE=shared_mock` сохраняет локальную demo-авторизацию, но
  использует один локальный Node.js runtime для заказов, бортов, смен и рейсов;
- `EXPO_PUBLIC_API_MODE=http` требует `EXPO_PUBLIC_API_BASE_URL`, выполняет
  реальный `POST /api/v1/auth/login`, сохраняет полученные tokens и сразу
  подтверждает серверную роль через `GET /api/v1/me`;
- access/refresh tokens и short-lived first-login challenge хранятся отдельно в
  Expo SecureStore на iOS/Android; они не попадают в React state, URL или логи;
- device identity создаёт и сохраняет UUID одной установки, а platform берётся из
  фактического iOS/Android runtime;
- общий `FetchApiTransport` добавляет JSON headers, timeout и Bearer token только
  при явном authenticated request; роль для mobile-навигации берётся только из
  ответа `/me`, а не из JWT или введённого login;
- в http-режиме Auth уже real HTTP, но admin и driver data намеренно остаются
  mock до следующих отдельных этапов;
- `PASSWORD_CHANGE_REQUIRED` безопасно сохраняет short-lived challenge и открывает
  обязательный экран нового пароля. `POST /api/v1/auth/complete-first-login`
  создаёт обычную сессию, затем приложение подтверждает роль через `GET /api/v1/me`.

Пока не реализованы: session bootstrap после холодного запуска, automatic refresh,
logout/logout-all, Admin API и Driver API.

Staging URL и тем более учётные данные не хранятся в исходном коде или документации.
