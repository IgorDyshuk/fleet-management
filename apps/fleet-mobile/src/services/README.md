# Services

Интеграции с устройством и backend отделяются от экранов:

- `api` — авторизованные HTTP/WebSocket-запросы через `@project-fleet/api-client`;
- `notifications` — регистрация push-токена и обработка уведомлений;
- `location` — разрешения, foreground/background GPS и отправка координат;
- `storage` — безопасное хранение токенов и локального состояния.

Для платформенных различий используются файлы `.ios.ts`, `.android.ts` и общий
интерфейс. GPS и push не должны быть размазаны по компонентам экранов.

## Auth HTTP foundation

Первый этап реальной Auth-интеграции подготовлен без изменения экранов входа:

- `EXPO_PUBLIC_API_MODE=mock` остаётся режимом по умолчанию и не обращается к
  staging;
- `EXPO_PUBLIC_API_MODE=http` требует `EXPO_PUBLIC_API_BASE_URL` и создаёт
  инфраструктуру для будущих HTTP-сервисов;
- access/refresh tokens и short-lived first-login challenge хранятся отдельно в
  Expo SecureStore на iOS/Android; они не попадают в React state, URL или логи;
- device identity создаёт и сохраняет UUID одной установки, а platform берётся из
  фактического iOS/Android runtime;
- общий `FetchApiTransport` добавляет JSON headers, timeout и Bearer token только
  при явном authenticated request; refresh и реальные Auth endpoint вызовы пока
  не подключены к UI.

Staging URL и тем более учётные данные не хранятся в исходном коде или документации.
