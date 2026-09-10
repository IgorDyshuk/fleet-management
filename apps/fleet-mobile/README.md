# R.I.P Fleet Mobile

Единое мобильное приложение R.I.P Fleet для администратора, диспетчера, логиста
и водителя на iOS и Android.
Проект создан на React Native, Expo SDK 57, TypeScript и Expo Router.

## Принцип ролей

После авторизации backend возвращает роль пользователя. Приложение открывает нужный
набор экранов:

- `logist` — очередь заказов, автопарк, назначение машины;
- `driver` — смена, борт, задания, статусы выполнения.

Это один бинарный файл приложения. Отдельные iOS- и Android-проекты не создаются.
Различия GPS, разрешений и push-уведомлений изолируются в платформенных сервисах.

## Порядок разработки

1. Core MVP: авторизация, смена, заказы, назначения и статусы — без карт и GPS.
2. Push-уведомления.
3. Фоновая геолокация и экран карты логиста.
4. EAS Build, Android APK и iOS TestFlight.

Идентификаторы пакетов iOS/Android и EAS project ID будут добавлены после решения,
на чьем аккаунте заказчика будут зарегистрированы production-сборки.

## Запуск из корня репозитория

```bash
npm run dev:mobile
npm run android
npm run ios
```

Для первого знакомства можно использовать Expo Go. Фоновый GPS и полная проверка
push-уведомлений потребуют development build на физическом устройстве.

## Общий mock для двух симуляторов

Чтобы диспетчер, логист, администратор и водитель на разных симуляторах видели
одно состояние заказов, бортов, смен и рейсов, используйте режим
`shared_mock`. Подробный порядок запуска и ограничения описаны в
[`docs/mobile-shared-mock-server.md`](../../docs/mobile-shared-mock-server.md).

Полный гайд по запуску iOS Simulator и переключению между `mock`, `shared_mock`
и `http` находится в [`docs/mobile-simulator-guide.md`](../../docs/mobile-simulator-guide.md).

## Брендинг и системная иконка

Экран входа использует оригинальный знак R.I.P / IN EDEM из `rip.dp.ua`.
Системные iOS- и Android-иконки, а также web favicon используют тот же знак в
безопасной центральной зоне. После изменения `assets/images/icon.png` или
Android adaptive icon нужно пересобрать native development build:

```bash
npx expo prebuild --platform ios
npm run ios

npx expo prebuild --platform android
npm run android
```

Простой reload Metro не обновляет иконку на домашнем экране устройства.
