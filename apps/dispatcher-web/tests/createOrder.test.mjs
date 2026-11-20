import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmptyForm, getFormErrors, toCreateOrderPayload } from '../../fleet-mobile/src/features/dispatcher/dispatcherOrderFormModel.ts';
import { createDispatcherServices } from '../src/features/workspace/readOnlyOrders.ts';
import { createOrderSubmission } from '../src/features/workspace/createOrderSubmission.ts';

const validForm = () => ({ ...createEmptyForm(), scheduledDate: '29.02.28', scheduledTime: '10:30',
  pickupAddress: ' Адреса подачі ', destinationAddress: ' Адреса доставки ', customerName: ' Тестовий клієнт ',
  customerPhone: '+38 (067) 123 45 67', operationType: 'mortuary_pickup', weight: '85,5', clientPrice: '12500,75', comment: ' Коментар ' });

test('shared mobile validation rejects incomplete forms, invalid dates, phones and amounts', () => {
  const empty = getFormErrors(createEmptyForm(), true);
  for (const key of ['pickupAddress', 'destinationAddress', 'customerName', 'customerPhone', 'operationType', 'weight', 'clientPrice']) assert.ok(empty[key]);
  assert.deepEqual(getFormErrors(validForm(), true), {});
  const errors = getFormErrors({ ...validForm(), scheduledDate: '29.02.27', scheduledTime: '24:60', customerPhone: '123', weight: '0', clientPrice: '-1' }, true);
  assert.deepEqual(Object.keys(errors).sort(), ['scheduledDate', 'scheduledTime', 'customerPhone', 'weight', 'clientPrice'].sort());
});

test('shared payload conversion normalizes phone, local date, decimal price and optional comment', () => {
  const payload = toCreateOrderPayload(validForm());
  assert.equal(payload.clientPriceMinor, 1250075);
  assert.equal(payload.deceasedWeightKg, 85.5);
  assert.equal(payload.customerPhone, '+380671234567');
  assert.equal(payload.customerName, 'Тестовий клієнт');
  assert.equal(payload.pickupAddress, 'Адреса подачі');
  assert.equal(new Date(payload.scheduledAt).getHours(), 10);
  assert.equal(new Date(payload.scheduledAt).getDate(), 29);
  assert.equal(toCreateOrderPayload({ ...validForm(), comment: ' ' }).dispatcherComment, null);
});

test('submission coalesces clicks and keeps the idempotency key on retry until payload changes', async () => {
  const inputs = [];
  let resolve;
  let fail = true;
  const submit = createOrderSubmission({ createOrder: async (input) => {
    inputs.push(input);
    if (fail) throw new Error('Temporary failure');
    return new Promise((done) => { resolve = done; });
  } });
  const payload = toCreateOrderPayload(validForm());
  await assert.rejects(submit(payload), /Temporary failure/);
  fail = false;
  const pending = submit(payload);
  assert.equal(submit(payload), pending);
  await Promise.resolve();
  resolve({ id: 'created' });
  await pending;
  assert.equal(inputs.length, 2);
  assert.equal(inputs[0].idempotencyKey, inputs[1].idempotencyKey);
  const changed = submit({ ...payload, customerName: 'Інший клієнт' });
  await Promise.resolve();
  resolve({ id: 'second' });
  await changed;
  assert.notEqual(inputs[1].idempotencyKey, inputs[2].idempotencyKey);
});

test('mock creation updates reads and creation history without exposing other mutations', async () => {
  const { read, create } = createDispatcherServices();
  const operationTypes = await create.listOperationTypes();
  const payload = toCreateOrderPayload({ ...validForm(), operationType: operationTypes[0].code });
  const submit = createOrderSubmission(create);
  const before = await read.listOperationalOrders();
  const order = await submit(payload);
  assert.equal((await read.listOperationalOrders()).length, before.length + 1);
  assert.equal((await read.getOrder(order.id)).customerName, payload.customerName);
  const history = await read.listOrderHistoryPage(order.id);
  assert.equal(history.items.length, 1);
  assert.equal(history.items[0].type, 'created');
  assert.equal((await submit(payload)).id, order.id);
  assert.equal((await read.listOperationalOrders()).length, before.length + 1);
  assert.equal(create.cancelOrder, undefined);
});
