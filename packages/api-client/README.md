# API Client

Общий типизированный клиент backend API для `dispatcher-web` и `fleet-mobile`.

После согласования API этот пакет должен генерироваться из канонического
OpenAPI-файла backend-команды. Вручную дублировать DTO между вебом и мобильным
приложением не нужно.

Пока endpoint adapters не подключены, пакет содержит общий `FetchApiTransport`:
он работает с подтверждённым `{ data, meta }` envelope, структурирует ошибки в
`ApiError` и не логирует headers, bodies или credential material. Mapping конкретных
Auth DTO и автоматический refresh будут добавлены отдельными этапами.
