import assert from 'node:assert/strict';
import test from 'node:test';
import { orderOperationLabels, orderOperationOptions } from '@project-fleet/shared';
import { createDispatcherServices } from '../src/features/workspace/readOnlyOrders.ts';
import { saveEditedOrder } from '../src/features/workspace/editOrderSubmission.ts';
import { getFormErrors, toForm } from '../../fleet-mobile/src/features/dispatcher/dispatcherOrderFormModel.ts';

test('web mock uses the same six choices, persists each operation and preserves the existing fields', async () => {
  const { read, create, edit } = createDispatcherServices();
  assert.deepEqual(await create.listOperationTypes(), [...orderOperationOptions]);
  for (const { code, name } of orderOperationOptions) {
    const created = await create.createOrder({ operationType: code, priority: 'planned', serviceClass: 'standard',
      customerName: 'QA Types Web', customerPhone: '+380671234567', pickupAddress: 'QA Pickup', destinationAddress: 'QA Destination',
      deceasedWeightKg: 85, clientPriceMinor: 100000, scheduledAt: new Date(Date.now() + 86400_000).toISOString(),
      idempotencyKey: `qa-web-type-${code}` });
    const detail = await read.getOrder(created.id);
    assert.equal(detail.operationType, code);
    assert.equal(orderOperationLabels[detail.operationType], name);
    const nextCode = orderOperationOptions.find((option) => option.code !== code).code;
    const updated = await saveEditedOrder(edit, detail, { ...toForm(detail), operationType: nextCode });
    assert.equal(updated.operationType, nextCode);
    const history = await read.listOrderHistoryPage(created.id);
    assert.ok(history.items.some((entry) => entry.changes.some((change) =>
      change.field === 'operationType' && change.before === code && change.after === nextCode)));
    assert.ok(getFormErrors({ ...toForm(detail), weight: '' }, true).weight,
      'Weight remains required even for goods delivery, per customer instruction');
  }
});
