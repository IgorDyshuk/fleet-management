import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(testDirectory, '../../..');
const read = (path) => readFile(join(repositoryRoot, path), 'utf8');

test('dispatcher edit route renders the dedicated order edit screen', async () => {
  const route = await read('apps/fleet-mobile/src/app/(app)/dispatcher/orders/[orderId]/edit.tsx');
  assert.ok(route.includes("import { DispatcherOrderEditScreen }"));
  assert.ok(route.includes('<DispatcherOrderEditScreen />'));
});

test('dispatcher create route reuses the form in create mode', async () => {
  const [route, layout, list, screen, orders] = await Promise.all([
    read('apps/fleet-mobile/src/app/(app)/dispatcher/orders/create.tsx'),
    read('apps/fleet-mobile/src/app/(app)/_layout.tsx'),
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherScreen.tsx'),
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderEditScreen.tsx'),
    read('apps/fleet-mobile/src/services/orders/ordersModel.ts'),
  ]);

  assert.ok(route.includes('DispatcherOrderCreateScreen'));
  assert.ok(layout.includes('dispatcher/orders/create'));
  assert.ok(list.includes('router.push("/(app)/dispatcher/orders/create")'));
  assert.ok(screen.includes('DispatcherOrderFormScreen mode="create"'));
  assert.ok(screen.includes('createEmptyForm'));
  assert.ok(screen.includes('Створити замовлення'));
  assert.ok(screen.includes('Перевірте поля, позначені червоним.'));
  assert.ok(screen.includes('Вкажіть коректний український номер'));
  assert.ok(screen.includes('required={false}'));
  assert.ok(screen.includes('router.replace(`/(app)/dispatcher/orders/${createdOrder.id}`)'));
  assert.ok(screen.includes('resolveCreateOrderAttempt(createAttemptRef.current, payload)'));
  assert.ok(screen.includes('idempotencyKey: attempt.idempotencyKey'));
  assert.ok(orders.includes('export interface CreateOrderInput'));
  assert.ok(orders.includes('createOrder(input: CreateOrderInput)'));
});

test('dispatcher order forms identify every invalid required value next to its field', async () => {
  const screen = await read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderEditScreen.tsx');

  assert.ok(screen.includes('const getFormErrors'));
  assert.ok(screen.includes("setError('Перевірте поля, позначені червоним.')"));
  assert.ok(screen.includes("errors.pickupAddress = 'Вкажіть адресу подачі.'"));
  assert.ok(screen.includes("errors.destinationAddress = 'Вкажіть адресу доставки.'"));
  assert.ok(screen.includes("errors.customerName = 'Вкажіть ім’я замовника.'"));
  assert.ok(screen.includes("errors.customerPhone = 'Вкажіть коректний український номер"));
  assert.ok(screen.includes("errors.operationType = 'Оберіть тип операції.'"));
  assert.ok(screen.includes("errors.weight = creating ? 'Вкажіть вагу більше нуля.'"));
  assert.ok(screen.includes("errors.clientPrice = 'Вкажіть ціну більше нуля.'"));
  assert.ok(screen.includes('error={fieldErrors.pickupAddress}'));
  assert.ok(screen.includes('error={fieldErrors.destinationAddress}'));
  assert.ok(screen.includes('error={fieldErrors.customerName}'));
  assert.ok(screen.includes('error={fieldErrors.customerPhone}'));
  assert.ok(screen.includes('validationError={fieldErrors.operationType}'));
  assert.ok(screen.includes('error={fieldErrors.weight}'));
  assert.ok(screen.includes('error={fieldErrors.clientPrice}'));
  assert.ok(screen.includes('styles.inputError'));
  assert.ok(screen.includes('accessibilityRole="alert"'));
  assert.match(screen, /<Field autoCapitalize="words" autoCorrect[\s\S]*?label="Адреса подачі" spellCheck textContentType="fullStreetAddress"/);
  assert.equal(screen.includes('autoComplete="street-address"'), false);
});

test('dispatcher edit screen exposes every confirmed editable order field', async () => {
  const screen = await read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderEditScreen.tsx');

  for (const field of [
    'Терміновість',
    'Клас',
    'Дата виконання',
    'Час подачі',
    'Адреса подачі',
    'Адреса доставки',
    'Ім’я замовника',
    'Телефон',
    'Тип операції',
    'Вага покійного, кг',
    'Ціна для клієнта, грн',
    'Коментар',
  ]) {
    assert.ok(screen.includes(field), `missing editable field: ${field}`);
  }

  assert.ok(screen.includes('UkrainianPhoneInput'));
  assert.ok(screen.includes('operationLabels'));
  assert.ok(screen.includes('ordersService.listOperationTypes()'));
  assert.ok(screen.includes('options={operationTypeOptions}'));
  assert.ok(screen.includes('Оберіть доступний тип операції зі списку сервера.'));
  assert.ok(screen.includes('formatDispatcherDate'));
  assert.ok(screen.includes('formatDispatcherTime'));
  assert.ok(screen.includes('dateTimeRow'));
  assert.ok(screen.includes('dateTimeField: { flex: 1'));
  assert.ok(screen.includes('MobileWorkspaceTabBar'));
  assert.ok(screen.includes('withTiming(selectedIndex'));
});

test('dispatcher edit selectors reuse the tab bar while keeping their color animation local', async () => {
  const [screen, tabBar] = await Promise.all([
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderEditScreen.tsx'),
    read('apps/fleet-mobile/src/components/navigation/MobileWorkspaceTabBar.tsx'),
  ]);

  assert.match(
    screen,
    /<MobileWorkspaceTabBar[\s\S]*?compact[\s\S]*?flat[\s\S]*?selectionColor=\{selectionColor\}[\s\S]*?tight/,
  );
  assert.ok(screen.includes('useSharedValue(getChoicePalette(String(value)).background)'));
  assert.ok(screen.includes('selectionColor.value = withTiming'));
  assert.ok(screen.includes("dispatcherBadgeColors.danger"));
  assert.ok(screen.includes("dispatcherBadgeColors.info"));
  assert.ok(screen.includes("dispatcherBadgeColors.standard"));
  assert.ok(screen.includes("dispatcherBadgeColors.vip"));
  assert.ok(screen.includes('dateTimeRow'));

  assert.ok(tabBar.includes('selectionColor?: SharedValue<string>'));
  assert.ok(tabBar.includes('backgroundColor: selectionColor?.value ?? colors.primary'));
  assert.ok(tabBar.includes('flatTabBar: { elevation: 0, shadowOpacity: 0 }'));
  assert.ok(tabBar.includes('tightTabBar: { padding: 2 }'));
  assert.ok(tabBar.includes('tightSelectionIndicator: { bottom: 2, left: 2, top: 2 }'));
  assert.ok(tabBar.includes('activeColor={tab.activeColor ?? colors.onPrimary}'));
});

test('confirmed form exit waits for the native sheet to close before removing the route', async () => {
  const screen = await read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderEditScreen.tsx');
  const confirmStart = screen.indexOf('const confirmAction = useCallback');
  const closedStart = screen.indexOf('const handleConfirmationClosed = useCallback');
  const confirm = screen.slice(confirmStart, closedStart);
  const closed = screen.slice(closedStart, screen.indexOf('return <SafeAreaView', closedStart));
  assert.ok(confirmStart >= 0 && closedStart > confirmStart);
  assert.ok(confirm.includes('if (!confirmation || leaveAfterConfirmationRef.current) return'));
  assert.ok(confirm.includes('leaveAfterConfirmationRef.current = true'));
  assert.ok(confirm.includes('setConfirmation(null)'));
  assert.equal(confirm.includes('leaveScreen('), false);
  assert.ok(closed.includes('if (!leaveAfterConfirmationRef.current) return'));
  assert.ok(closed.indexOf('leaveAfterConfirmationRef.current = false') < closed.indexOf('leaveScreen(returnToParent)'));
  assert.equal(/setTimeout|requestAnimationFrame/.test(closed), false);
  assert.ok(screen.includes('onClosed={handleConfirmationClosed}'));
});

test('form confirmations use a bounded fast close without changing other modal defaults', async () => {
  const [form, confirmation, modal] = await Promise.all([
    read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderEditScreen.tsx'),
    read('apps/fleet-mobile/src/features/driver/components/ConfirmModal.tsx'),
    read('apps/fleet-mobile/src/features/driver/components/DriverModal.tsx'),
  ]);
  assert.ok(form.includes('closingAnimationSpeed="fast"'));
  assert.ok(confirmation.includes('closingAnimationSpeed={closingAnimationSpeed}'));
  assert.ok(modal.includes("closingAnimationSpeed = 'default'"));
  assert.ok(modal.includes('const FAST_SHEET_CLOSE_DURATION_MS = 180;'));
  assert.ok(modal.includes('const FAST_CLOSE_COMPLETION_MS = FAST_SHEET_CLOSE_DURATION_MS + 32;'));
  assert.ok(modal.includes("closingAnimationSpeed === 'fast' ? FAST_CLOSE_COMPLETION_MS : CLOSE_COMPLETION_FALLBACK_MS"));
  assert.ok(modal.includes('fastClose ? withTiming(sheetHiddenOffset'));
  assert.equal(modal.includes('scheduleOnRN('), false);
});

test('dispatcher edit screen protects unsaved changes on every exit path', async () => {
  const screen = await read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderEditScreen.tsx');

  assert.ok(screen.includes('usePreventRemove'));
  assert.ok(screen.includes('usePreventRemove(shouldConfirmExit && !isLeaving'));
  assert.ok(screen.includes('hasUnsavedChanges'));
  assert.ok(screen.includes('const shouldConfirmExit = creating || hasUnsavedChanges;'));
  assert.match(screen, /if \(!shouldConfirmExit\) \{[\s\S]*?leaveScreen\(returnToParent\);/);
  assert.ok(screen.includes('const leaveScreen = useCallback'));
  assert.ok(screen.includes('const pendingNavigationRef = useRef'));
  assert.ok(screen.includes('setIsLeaving(true)'));
  assert.match(screen, /useEffect\(\(\) => \{\s*if \(!isLeaving \|\| !pendingNavigationRef\.current\) return;/);
  assert.match(screen, /const frame = requestAnimationFrame\(navigate\);/);
  assert.ok(screen.includes("setConfirmation('leave')"));
  assert.ok(screen.includes("setConfirmation('cancel')"));
  assert.ok(screen.includes('Вийти без збереження?'));
  assert.ok(screen.includes('Скасувати зміни?'));
  assert.ok(screen.includes('Зберегти зміни?'));
  assert.ok(screen.includes('visible={confirmation !== null}'));
});

test('dispatcher edit save flow rebases system-only version conflicts and preserves the dispatcher draft', async () => {
  const screen = await read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderEditScreen.tsx');
  const orders = await read('apps/fleet-mobile/src/services/orders/ordersModel.ts');

  assert.ok(screen.includes('expectedVersion: order!.version ?? 1'));
  assert.ok(screen.includes('let updatedOrder: OrderDetail;'));
  assert.ok(screen.includes('updatedOrder = await updateOrder(order!.id, input);'));
  assert.ok(screen.includes('setOrder(updatedOrder);'));
  assert.ok(screen.includes('setForm(toForm(updatedOrder));'));
  assert.match(
    screen,
    /let updatedOrder: OrderDetail;[\s\S]*?updatedOrder = await updateOrder\(order!\.id, input\);[\s\S]*?leaveScreen\(returnToParent\);/,
  );
  assert.ok(orders.includes('expectedVersion: number'));
  assert.ok(orders.includes('updateOrder(orderId: string, input: UpdateOrderInput)'));
  assert.ok(screen.includes('const hasSameEditableValues'));
  assert.ok(screen.includes('const isOrderVersionConflict'));
  assert.ok(screen.includes('const latestOrder = await getOrder(order!.id);'));
  assert.ok(screen.includes('if (!hasSameEditableValues(order!, latestOrder)) throw cause;'));
  assert.ok(screen.includes('expectedVersion: latestOrder.version ?? 1'));
  assert.ok(screen.includes('const refreshAfterVersionConflict'));
  assert.ok(screen.includes('setOrder(latestOrder);'));
  assert.equal(screen.includes('setForm(toForm(latestOrder));'), false);
  assert.ok(screen.includes('Оновити версію'));
  assert.ok(screen.includes('disabled={saving || versionConflict}'));
});

test('dispatcher date and time modals dismiss only through the backdrop or explicit actions', async () => {
  const screen = await read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderEditScreen.tsx');

  assert.ok(screen.includes('accessibilityLabel="Закрити календар"'));
  assert.ok(screen.includes('accessibilityLabel="Закрити вибір часу"'));
  assert.ok(screen.includes('onPress={(event) => event.stopPropagation()}'));
  assert.ok(screen.includes('onPress={onConfirm}'));
  assert.ok(screen.includes('requestAnimationFrame'));

  const timePicker = screen.slice(screen.indexOf('function DispatcherTimePicker'));
  assert.match(timePicker, /useEffect\(\(\) => \{[\s\S]*?\}, \[progress, visible\]\);/);
  assert.ok(timePicker.includes('progress.stopAnimation()'));
});
