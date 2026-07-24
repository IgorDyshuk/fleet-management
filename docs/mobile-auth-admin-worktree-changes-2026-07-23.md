# Project Fleet — изменения после последнего commit

Дата: 23 июля 2026 года  
Базовый commit: `896df5c feat(auth): add admin profile completion flow`

## 1. Что изменилось в мобильной авторизации

После последнего commit доработан mock-сценарий новой архитектуры первого входа
администратора.

Теперь demo-admin проходит более реалистичный lifecycle:

```text
admin.fleet + временный пароль
→ обязательная смена пароля
→ обязательное заполнение профиля admin
→ служебный login admin.fleet отключается
→ дальнейший вход только по телефону и новому личному паролю
```

Изменения:

- экран входа больше не позиционирует поле как `Телефон або email`;
- новое название поля: `Телефон або службовий логін`;
- placeholder изменён на `+380… або admin.fleet`;
- mock-admin после завершения профиля теряет возможность входить через
  `admin.fleet`;
- после onboarding login mock-аккаунта заменяется на сохранённый номер телефона;
- добавлена dev-кнопка `Скинути demo-сценарій першого входу`, чтобы можно было
  заново проверить bootstrap flow без ручной очистки хранилища;
- сброс demo-сценария очищает session storage, pending password challenge,
  текущую авторизацию и возвращает исходные mock-аккаунты.

Затронутые файлы:

- `apps/fleet-mobile/src/app/(auth)/login.tsx`
- `apps/fleet-mobile/src/state/AuthProvider.tsx`
- `apps/fleet-mobile/src/services/auth/mockAuthService.ts`
- `apps/fleet-mobile/src/services/auth/demoLoginCatalog.ts`
- `apps/fleet-mobile/src/services/composition/createAppServices.ts`

## 2. Что изменилось в структуре demo login catalog

Раньше подсказки demo-аккаунтов были статическим списком.

Теперь `MockDemoLoginCatalog` получает данные напрямую из `MockAuthService`.
Это нужно, потому что mock-аккаунт администратора меняется во время onboarding:
после заполнения профиля его login становится номером телефона, а не
`admin.fleet`.

Добавленные методы:

- `MockAuthService.listDemoAccounts()`
- `MockAuthService.resetDemoScenario()`
- `DemoLoginCatalog.resetScenario()`

Практический эффект:

- UI всегда показывает актуальные mock-данные;
- demo-сценарий можно вернуть в начальное состояние одной кнопкой;
- поведение mock-режима ближе к будущему backend contract.

## 3. Что изменилось в admin pager

В `AdminScreen.tsx` доработана стабильность переключения вкладок административной
зоны:

- обновление состояния tab transition вынесено в стабильный callback;
- повторная запись одинакового `activeTabIndex` больше не вызывает лишний React
  update;
- изменение ширины tab bar игнорирует микроскопические sub-pixel колебания;
- `runOnJS` теперь вызывает стабильный updater, а не setter напрямую.

Логика экранов администратора не менялась. Изменение касается только поведения
pager/tab bar и предотвращения лишних обновлений состояния.

Затронутый файл:

- `apps/fleet-mobile/src/features/admin/AdminScreen.tsx`

## 4. Что добавлено в тесты

Добавлены проверки mock auth lifecycle:

- завершённый admin больше не может войти через bootstrap login `admin.fleet`;
- завершённый admin может войти через сохранённый телефон и постоянный пароль;
- reset demo-сценария очищает session storage;
- reset возвращает исходный bootstrap login и временный пароль;
- экран входа содержит новый текст поля и кнопку reset demo-сценария.

Затронутые файлы:

- `apps/fleet-mobile/tests/mockAuthService.test.mjs`
- `apps/fleet-mobile/tests/authFlowContracts.test.mjs`

## 5. Документы для backend-разработчика

После последнего commit в worktree также есть новые backend-документы:

- `docs/backend-auth-admin-readiness-2026-07-23.md`
- `docs/backend-admin-integration-remediation.md`

Их назначение:

- зафиксировать, что текущий backend частично соответствует старому контракту,
  но ещё не готов к новой auth/onboarding-архитектуре;
- описать P0-доработки для admin bootstrap login, `profileCompleted`,
  `complete-profile`, phone-only login после onboarding и Worker API;
- отделить read-only интеграцию админки от небезопасных mutations;
- зафиксировать требования к RBAC, DTO, OpenAPI, audit, versions и test data.

## 6. Локальная runtime-настройка

Локальный файл `apps/fleet-mobile/.env.local` сейчас находится в ignored-файлах и
не попадёт в commit.

Текущее локальное значение:

```env
EXPO_PUBLIC_API_MODE=mock
EXPO_PUBLIC_API_BASE_URL=https://696d-217-174-50-68.ngrok-free.app
EXPO_PUBLIC_API_TIMEOUT_MS=15000
```

Такое состояние нужно для проверки mock onboarding flow без зависимости от
backend, потому что staging API ещё не реализует новую схему полностью.

## 7. Проверка

После изменений были запущены:

```text
npm run test:mobile
npm run typecheck
npm run lint
git diff --check
```

Результат:

- mobile tests: passed, 226/226;
- typecheck: passed;
- lint: passed;
- diff whitespace check: passed.

## 8. Что важно перед следующим commit

В worktree есть изменения двух типов:

1. Исходники мобильного приложения и тесты.
2. Документация для backend и текущий changelog-документ.

Ignored-файлы вроде `.env.local`, `.expo`, `dist`, `ios`, `expo-env.d.ts` не
нужно добавлять в commit, если отдельно не будет принято другое решение.

Рекомендуемый смысл следующего commit:

```text
feat(auth): align mock onboarding with admin bootstrap flow
```

