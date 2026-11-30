# Кабинет диспетчера

React, Vite и TypeScript. Режим и адрес API общие с мобильным приложением.
Поддерживаются реальный backend (`http`), общий mock-сервер (`shared_mock`)
и локальный mock (`mock`). При отсутствии настройки режим по умолчанию — `http`.

## Запуск

Из корня репозитория:

```sh
# Настройте apps/fleet-mobile/.env.local (общий файл для mobile и web)
npm run dev:web
```

Адрес: `http://localhost:5173/fleet-management/`.
API-настройки обоих клиентов читаются из `apps/fleet-mobile/.env.local`: `EXPO_PUBLIC_API_MODE`, `EXPO_PUBLIC_API_BASE_URL` и `EXPO_PUBLIC_API_TIMEOUT_MS`. Режим `http` подключает backend, `shared_mock` — общий mock-сервер, `mock` — локальные данные. Vite отслеживает этот файл и перезапускается при изменении; Metro нужно перезапустить вручную с `--clear`.

Данные входа для mock:
`+380671112204` / `DispatcherDemo2026!`. В режиме `mock` локальные заказы сбрасываются после
перезагрузки или повторного входа; в `shared_mock` заказы общие с мобильными клиентами; сохранённая HTTP-сессия в mock не читается.

Адрес стенда задаётся в `apps/fleet-mobile/.env.local`; при смене ngrok-туннеля обновить этот файл. Backend должен разрешать CORS для origin веб-кабинета
и заголовков `Authorization`, `Content-Type`, `Idempotency-Key` и
`ngrok-skip-browser-warning` (последний используется только для ngrok-free.dev).

## Подключённые запросы

| Функция | Запрос |
| --- | --- |
| Вход | `POST /api/v1/auth/login` с `device.platform=web` |
| Первый вход с временным паролем | `POST /api/v1/auth/complete-first-login` |
| Восстановление/профиль/проверка доступа | `GET /api/v1/me` |
| Обновление токенов | `POST /api/v1/auth/refresh` |
| Выход | `POST /api/v1/auth/logout`, `activeShiftHandling=none` |
| Активные заказы | `GET /api/v1/orders?lifecycle=operational` |
| Архив и поиск в архиве | `GET /api/v1/orders?status=…&limit=…&cursor=…&search=…` |
| Детали | `GET /api/v1/orders/:id` |
| История | `GET /api/v1/orders/:id/history?limit=…&cursor=…` |
| Типы операций | `GET /api/v1/operation-types` |
| Создание | `POST /api/v1/orders`, `Idempotency-Key` |
| Редактирование | `PATCH /api/v1/orders/:id`, `expectedVersion`, `Idempotency-Key` |

Используются мобильные `HttpOrdersService`, `SessionAwareApiTransport` и общий
`HttpAuthService` без копирования DTO и маппинга ответов. Тип операции
отправляется как серверный `operationTypeId`. Денежные суммы — в minor units,
телефон — в каноническом формате, дата — ISO. Создание сохраняет один ключ
на повтор того же payload; редактирование обрабатывает конфликт версии по
мобильному правилу. Команды назначения/отмены доступны логисту в mobile и
не добавлены диспетчеру.

## Сессия и обновление

Сессия хранится в `sessionStorage` текущей вкладки и восстанавливается после
перезагрузки через `/me` или refresh. Пароль не сохраняется, одноразовый токен
первого входа хранится только в памяти. Идентификатор установки — в
`localStorage`. Другие роли не допускаются в кабинет диспетчера.
При истечении access token используется refresh; на 401 допускается один
безопасный повтор GET или команды с тем же ключом идемпотентности. Ошибки
истёкшей/отозванной сессии очищают локальный доступ, сетевой сбой — нет.
Выход подтверждается сервером; при сетевой ошибке модалка показывает ошибку.

В HTTP используется Socket.IO `/events` с транспортом WebSocket. События вызывают загрузку актуальных данных через REST; регулярный polling выключен. Переподключение вызывает однократную синхронизацию. В mock/shared_mock остаётся опрос локального сервиса.
Внутренние уведомления используют мобильные правила изменений проекций,
очередь и дедупликацию. Системные браузерные push и звук не подключены.

В mock используются локальные fixtures и каталог демонстрационной истории.
В HTTP используются только серверные данные, искусственная история не добавляется.

## Проверки

```sh
npm run build:web
npm run lint --workspace @project-fleet/dispatcher-web
npm run test --workspace @project-fleet/dispatcher-web
npm run test --workspace @project-fleet/api-client
node --experimental-strip-types --test apps/fleet-mobile/tests/httpOrdersService.test.mjs apps/fleet-mobile/tests/sessionAwareTransport.test.mjs
```

HTTP-тесты проверяют реальные сервисы с подменой только fetch: авторизацию,
платформу web, все запросы диспетчера, заголовки, payload, refresh после 401,
отказ другой роли, первый вход, восстановление и ошибки выхода. Они не создают
заказы на живом стенде.
