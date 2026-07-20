# Project Fleet

Project Fleet — система управления заказами и автопарком ритуального бюро.

Репозиторий организован как npm monorepo: веб-кабинет диспетчера, единое мобильное
приложение логиста и водителя и общий frontend-код находятся рядом, но собираются
как отдельные приложения.

## Структура

```text
apps/
  dispatcher-web/  React + Vite, рабочее место диспетчера
  fleet-mobile/    React Native + Expo, приложение логиста и водителя
packages/
  api-client/      общий типизированный клиент backend API
  shared/          общие типы и бизнес-константы
contracts/         согласованные версии API-контрактов
docs/               проектная и backend-документация
```

Backend рекомендуется разрабатывать в отдельном репозитории. Он предоставляет один
API и одну базу данных для обоих frontend-приложений.

## Быстрый старт

```bash
npm install
```

Веб-кабинет:

```bash
npm run dev:web
npm run build:web
```

Мобильное приложение:

```bash
npm run dev:mobile
npm run android
npm run ios
```

Общие проверки:

```bash
npm run test
npm run typecheck
npm run lint
```

Подробные mobile-тесты и отчёт покрытия требуют Node.js 22:

```bash
npm run test:mobile
npm run test:coverage:mobile
```

## Текущее состояние

- утвержденная браузерная демоверсия перенесена в `apps/dispatcher-web` и остаётся
  запускаемой;
- её диспетчерская часть становится production-вебом;
- браузерные экраны логиста, водителя и смены пока служат сценарным и визуальным
  референсом;
- в `apps/fleet-mobile` создан отдельный нативный каркас для iOS и Android;
- первым реализуется Core MVP без карт и GPS;
- карты и фоновая геолокация добавляются следующим модулем.

Прототип не продублирован в отдельной рабочей папке: его исходное состояние доступно
через историю Git, а действующая версия развивается дальше в `dispatcher-web`.

## Документация

- [Архитектура репозитория](./docs/repository-architecture.md)
- [Сводная документация проекта](./docs/project-fleet-specification.md)
- [Техническое задание для backend-разработчика](./docs/backend-requirements.md)
- [Создание пользователей и первый вход](./docs/user-provisioning-and-first-login.md)
- [Описание демоверсии](./docs/project-fleet-demo.md)
- [Сценарий мобильного экрана водителя](./docs/driver-flow.md)
- [Тестирование и текущие результаты](./docs/testing.md)
- [Отложенные GPS-идеи и Geo-backlog](./docs/gps-backlog.md)
