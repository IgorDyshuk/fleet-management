# API Client

Общий типизированный клиент backend API для `dispatcher-web` и `fleet-mobile`.

После согласования API этот пакет должен генерироваться из канонического
OpenAPI-файла backend-команды. Вручную дублировать DTO между вебом и мобильным
приложением не нужно.

Пакет содержит общий `FetchApiTransport`: он работает с подтверждённым
`{ data, meta }` envelope, структурирует ошибки в `ApiError` и не логирует headers,
bodies или credential material.

`HttpAuthService` реализует подтверждённые Auth paths: login,
`complete-first-login`, refresh, `/me` и logout.
Он валидирует внешние JSON-ответы как `unknown`, хранит session через переданный
secure storage и открывает роль только после успешного `/me`. При старте он
использует действующий access token либо обновляет истёкший через refresh token.
Обычный logout завершает только текущую серверную сессию и очищает обычную
session вместе с first-login challenge. Он не использует `logout-all`; для
водительских вариантов сохранения или завершения смены нужен отдельный этап.
До него HTTP-выход водителя намеренно заблокирован, а mock-сценарий не меняется.
