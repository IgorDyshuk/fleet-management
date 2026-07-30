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
  assert.ok(screen.includes('formatDispatcherDate'));
  assert.ok(screen.includes('formatDispatcherTime'));
});

test('dispatcher edit screen protects unsaved changes on every exit path', async () => {
  const screen = await read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderEditScreen.tsx');

  assert.ok(screen.includes('useNavigation'));
  assert.ok(screen.includes("navigation.addListener('beforeRemove'"));
  assert.ok(screen.includes('hasUnsavedChanges'));
  assert.ok(screen.includes('allowLeaveRef'));
  assert.ok(screen.includes("setConfirmation('leave')"));
  assert.ok(screen.includes("setConfirmation('cancel')"));
  assert.ok(screen.includes('Вийти без збереження?'));
  assert.ok(screen.includes('Скасувати зміни?'));
  assert.ok(screen.includes('Зберегти зміни?'));
  assert.ok(screen.includes('visible={confirmation !== null}'));
});

test('dispatcher edit save flow is version-safe and leaves only after success', async () => {
  const screen = await read('apps/fleet-mobile/src/features/dispatcher/DispatcherOrderEditScreen.tsx');
  const orders = await read('apps/fleet-mobile/src/services/orders/ordersModel.ts');

  assert.ok(screen.includes('expectedVersion: order.version ?? 1'));
  assert.ok(screen.includes('const updatedOrder = await ordersService.updateOrder(order.id, input);'));
  assert.ok(screen.includes('setOrder(updatedOrder);'));
  assert.ok(screen.includes('setForm(toForm(updatedOrder));'));
  assert.match(
    screen,
    /const updatedOrder = await ordersService\.updateOrder\(order\.id, input\);[\s\S]*?allowLeaveRef\.current = true;[\s\S]*?router\.back\(\);/,
  );
  assert.ok(orders.includes('expectedVersion: number'));
  assert.ok(orders.includes('updateOrder(orderId: string, input: UpdateOrderInput)'));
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
