import assert from 'node:assert/strict';
import test from 'node:test';
import { createDispatcherServices } from '../src/features/workspace/readOnlyOrders.ts';
import { saveEditedOrder } from '../src/features/workspace/editOrderSubmission.ts';
import { toForm } from '../../fleet-mobile/src/features/dispatcher/dispatcherOrderFormModel.ts';
import { readRoute, routeHash } from '../src/features/workspace/workspaceRoute.ts';

test('edit deep links preserve the third order tab', () => {
  const route = readRoute('#/orders?order=mock-order-1253&tab=edit');
  assert.equal(route.tab, 'edit');
  assert.deepEqual(readRoute(routeHash(route)), route);
});

test('editing prefilled values persists changes and appends history after showcase versions', async () => {
  const { read, edit } = createDispatcherServices();
  const initial = await read.getOrder('mock-order-1253');
  const form = toForm(initial);
  assert.equal(form.customerName, initial.customerName);
  assert.equal(Number(form.clientPrice) * 100, initial.clientPriceMinor);
  const updated = await saveEditedOrder(edit, initial, { ...form, customerName: 'Змінений клієнт', comment: 'Новий коментар', weight: '' });
  assert.equal(updated.customerName, 'Змінений клієнт');
  assert.equal(updated.deceasedWeightKg, null);
  assert.equal(updated.version, initial.version + 1);
  assert.equal((await read.getOrder(initial.id)).dispatcherComment, 'Новий коментар');
  assert.equal((await read.listOperationalOrders()).find((order) => order.id === initial.id).version, updated.version);
  const history = await read.listOrderHistoryPage(initial.id, { limit: 1 });
  assert.equal(history.items[0].versionAfter, updated.version);
  assert.equal(history.items[0].versionBefore, initial.version);
  assert.ok(history.items[0].changes.some((change) => change.field === 'customerName'));
  assert.ok(history.items[0].changes.every((change) => change.field !== 'scheduledAt'));
  assert.equal(updated.scheduledAt, initial.scheduledAt);
  const next = await saveEditedOrder(edit, updated, { ...toForm(updated), customerName: 'Ще одна зміна' });
  const page = await read.listOrderHistoryPage(initial.id, { limit: 2 });
  assert.deepEqual(page.items.map((entry) => entry.versionAfter), [next.version, updated.version]);
});

test('a real editable-value conflict is not silently overwritten', async () => {
  const { read, edit } = createDispatcherServices();
  const baseline = await read.getOrder('mock-order-1252');
  await saveEditedOrder(edit, baseline, { ...toForm(baseline), customerName: 'Інший диспетчер' });
  const draft = { ...toForm(baseline), comment: 'Мій чернетковий коментар' };
  await assert.rejects(saveEditedOrder(edit, baseline, draft), { code: 'ORDER_VERSION_CONFLICT' });
  assert.equal(draft.comment, 'Мій чернетковий коментар');
  assert.equal((await read.getOrder(baseline.id)).customerName, 'Інший диспетчер');
});

test('system-only version changes retry exactly once against the latest version', async () => {
  const { read } = createDispatcherServices();
  const baseline = await read.getOrder('mock-order-1252');
  const calls = [];
  const service = {
    getOrder: async () => ({ ...baseline, version: baseline.version + 1 }),
    updateOrder: async (id, input) => {
      calls.push(input.expectedVersion);
      if (calls.length === 1) throw { code: 'ORDER_VERSION_CONFLICT' };
      return { ...baseline, customerName: input.customerName, version: input.expectedVersion + 1 };
    },
  };
  const result = await saveEditedOrder(service, baseline, { ...toForm(baseline), customerName: 'Моя зміна' });
  assert.deepEqual(calls, [baseline.version, baseline.version + 1]);
  assert.equal(result.customerName, 'Моя зміна');
});
