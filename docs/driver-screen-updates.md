# Обновления экрана водителя

## Что изменено

Экран водителя теперь показывает класс обслуживания рейса (`Стандарт` или
`VIP`) вместо удалённого поля «Габарит». Это одинаково работает в карточке
рейса, деталях рейса и окне срочного назначения.

Срочное назначение нельзя случайно закрыть как обработанное. Его можно
свернуть кнопкой, тапом по затемнённой области или свайпом вниз. В свернутом
состоянии остаётся нижняя плашка с номером заказа, таймером и кнопкой открытия.

Во время перехода плашка сначала отрисовывается внутри нативного листа, а
затем передаётся на основной экран. Поэтому при открытии и закрытии нет пустого
кадра между модалкой и карточкой ожидания.

В нижней панели срочного назначения кнопки «Прийняти рейс» и «Відмовитися»
расположены в одну строку. Кнопка отказа использует красный danger-вариант.

## Где реализовано

- `apps/fleet-mobile/src/features/driver/DriverScreen.tsx` — состояние
  свернутого назначения и удержание рейса во время закрытия;
- `apps/fleet-mobile/src/features/driver/components/UrgentTripModal.tsx` —
  карточка ожидания, переходный underlay, таймер и действия;
- `apps/fleet-mobile/src/features/driver/components/DriverModal.tsx` —
  underlay и callback до начала анимации закрытия;
- `apps/fleet-mobile/src/features/driver/components/TripCard.tsx` и
  `TripDetailsModal.tsx` — отображение класса обслуживания;
- `apps/fleet-mobile/src/features/driver/driverUrgentModalLifecycle.ts` —
  удержание срочного рейса при обновлении данных;
- `apps/fleet-mobile/src/services/driver/httpMobileDriverService.ts` —
  HTTP-проекция рейсов водителя и versioned/idempotent команды;
- `apps/fleet-mobile/src/services/fleet/mockFleetService.ts` и
  `src/services/mock/createMockScenario.ts` — mock-данные класса обслуживания;
- `packages/shared/src/index.ts` — тип `DriverTripServiceClass`.

## Проверка

```bash
npm run typecheck --workspace=@project-fleet/fleet-mobile
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types --test \
  apps/fleet-mobile/tests/driverScreenUpdates.test.mjs \
  apps/fleet-mobile/tests/driverUrgentModalLifecycle.test.mjs \
  apps/fleet-mobile/tests/httpMobileDriverService.test.mjs \
  apps/fleet-mobile/tests/uiContracts.test.mjs
```
