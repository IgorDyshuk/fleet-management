import assert from 'node:assert/strict';
import test from 'node:test';

import {
  attentionShortLabels,
  getAttentionPresentation,
  getLatestActiveAttentionReasons,
} from '../src/features/logist/logistAttentionModel.ts';
import { mockOrderFixtures } from '../src/services/orders/mockOrderFixtures.ts';

test('attention presentation keeps the latest unresolved reason per operational group', () => {
  const reasons = getLatestActiveAttentionReasons([
    {
      code: 'driver_confirmation_timeout',
      detectedAt: '2026-08-06T10:00:00.000Z',
      details: null,
      resolvedAt: null,
      resolvedBy: null,
      source: 'system',
      summary: 'Стара причина',
    },
    {
      code: 'driver_confirmation_timeout',
      detectedAt: '2026-08-06T10:00:15.000Z',
      details: null,
      resolvedAt: null,
      resolvedBy: null,
      source: 'system',
      summary: 'Остання причина',
    },
    {
      code: 'manual_attention',
      detectedAt: '2026-08-06T10:00:20.000Z',
      details: null,
      resolvedAt: null,
      resolvedBy: null,
      source: 'logist',
      summary: 'Водій не підтвердив готовність — потрібне нове призначення',
    },
    {
      code: 'pickup_soon',
      detectedAt: '2026-08-06T10:00:10.000Z',
      details: null,
      resolvedAt: null,
      resolvedBy: null,
      source: 'system',
      summary: 'Інша причина',
    },
  ]);

  assert.deepEqual(reasons.map((reason) => reason.summary), [
    'Водій не підтвердив готовність — потрібне нове призначення',
    'Остання причина',
    'Інша причина',
  ]);
});

test('attention grouping does not infer a driver decision from summary text', async () => {
  const { getLatestActiveAttentionReasons } = await import('../src/features/logist/logistAttentionModel.ts');
  const reasons = getLatestActiveAttentionReasons([{
    code: 'manual_attention',
    detectedAt: '2026-08-06T10:00:00.000Z',
    details: null,
    resolvedAt: null,
    resolvedBy: null,
    source: 'logist',
    summary: 'Водій не підтвердив готовність — потрібне нове призначення',
  }]);

  assert.equal(reasons[0]?.code, 'manual_attention');
});

test('attention badges stay within two operational words for every reason code', () => {
  for (const [code, label] of Object.entries(attentionShortLabels)) {
    assert.ok(label.trim().split(/\s+/u).length <= 2, `${code} has a long badge: ${label}`);
    const presentation = getAttentionPresentation({
      code,
      detectedAt: '2026-08-06T10:00:00.000Z',
      details: null,
      resolvedAt: null,
      resolvedBy: null,
      source: 'system',
      summary: 'Причина',
    });
    assert.ok(presentation.title);
    assert.ok(presentation.description);
    assert.ok(presentation.action);
  }
});

test('attention details expose driver reason, comment and next action', () => {
  const presentation = getAttentionPresentation({
    code: 'driver_rejected',
    detectedAt: '2026-08-06T10:00:00.000Z',
    details: {
      driverComment: 'Потрібне інше оснащення',
      driverRejectionReason: 'order_conditions_mismatch',
    },
    resolvedAt: null,
    resolvedBy: null,
    source: 'driver',
    summary: 'старий текст не використовується для класифікації',
  });

  assert.equal(presentation.shortLabel, 'Водій відмовив');
  assert.match(presentation.description, /Умови замовлення не підходять/);
  assert.equal(presentation.driverComment, 'Потрібне інше оснащення');
  assert.match(presentation.action, /інший борт/);
});

test('mock fixtures contain a real order for every operational attention reason', () => {
  const attentionOrders = mockOrderFixtures.filter((order) =>
    order.id.startsWith('mock-attention-'),
  );
  const attentionReasons = attentionOrders.flatMap((order) => order.attentionReasons ?? []);

  assert.equal(attentionOrders.length, 8);
  assert.deepEqual(
    new Set(attentionReasons.map((reason) => reason.code)),
    new Set(Object.keys(attentionShortLabels)),
  );

  for (const reason of attentionReasons) {
    const presentation = getAttentionPresentation(reason);
    assert.ok(presentation.shortLabel);
    assert.ok(presentation.title);
    assert.ok(presentation.description);
    assert.ok(presentation.action);
  }
});
