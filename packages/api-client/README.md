# API Client

Общий типизированный клиент backend API для `dispatcher-web` и `fleet-mobile`.

После согласования API этот пакет должен генерироваться из канонического
OpenAPI-файла backend-команды. Вручную дублировать DTO между вебом и мобильным
приложением не нужно.

Пакет содержит общий `FetchApiTransport`: он работает с подтверждённым
`{ data, meta }` envelope, структурирует ошибки в `ApiError` и не логирует headers,
bodies или credential material.

`HttpAuthService` реализует подтверждённые Auth paths: login,
`complete-first-login`, refresh и `/me`.
Он валидирует внешние JSON-ответы как `unknown`, хранит session через переданный
secure storage и открывает роль только после успешного `/me`. При старте он
использует действующий access token либо обновляет истёкший через refresh token.
Logout и остальные HTTP adapters остаются отдельными этапами.
