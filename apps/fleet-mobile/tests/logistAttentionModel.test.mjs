import assert from 'node:assert/strict';
import test from 'node:test';

import { getLatestActiveAttentionReasons } from '../src/features/logist/logistAttentionModel.ts';

test('attention presentation keeps only the latest unresolved reason per code', () => {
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

  assert.deepEqual(reasons.map((reason) => reason.summary), ['Водій не підтвердив готовність — потрібне нове призначення', 'Інша причина']);
});
