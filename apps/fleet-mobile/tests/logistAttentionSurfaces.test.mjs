import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  getAttentionPresentation,
  getLogistConditionsAttentionContent,
  getSynchronizedActiveAttentionReasons,
} from '../src/features/logist/logistAttentionModel.ts';

const activeReason = (code, details = null) => ({
  code,
  detectedAt: '2026-08-31T08:00:00.000Z',
  details,
  resolvedAt: null,
  resolvedBy: null,
  source: 'system',
  summary: 'Тестова причина',
});

const surfaceCases = [
  {
    code: 'assignment_conflict',
    description: 'Обраний часовий інтервал перетинається з іншим призначенням.',
    title: 'Призначення конфліктує з графіком',
  },
  {
    code: 'driver_confirmation_timeout',
    description: 'Водій не відповів протягом п’яти хвилин після призначення.',
    details: {
      driverName: 'Олег Петренко',
      vehicleBoardNumber: 'Борт 04',
      vehicleModel: 'Mercedes-Benz Sprinter',
    },
    title: 'Водій не підтвердив готовність',
    variant: 'driver',
  },
  {
    code: 'driver_rejected',
    description: 'Потрібно врахувати причину відмови та обрати інший доступний борт.',
    details: {
      driverName: 'Олег Петренко',
      driverRejectionReason: 'order_conditions_mismatch',
      vehicleBoardNumber: 'Борт 04',
      vehicleModel: 'Mercedes-Benz Sprinter',
    },
    title: 'Водій не прийняв термінове замовлення',
    variant: 'driver',
  },
  {
    code: 'manual_attention',
    description: 'Замовлення потрібно закріпити за іншим бортом. Збережені умови залишилися в чернетці.',
    title: 'Попереднє призначення завершено',
  },
  {
    code: 'order_changed',
    compactDescription: 'Змінено: Час виконання, Адреса подачі',
    description: 'Після призначення змінилися дані, які можуть впливати на доступність борта.',
    details: { changedFields: 'scheduledAt, pickupAddress' },
    title: 'Критичні дані замовлення змінилися',
  },
  {
    code: 'pickup_overdue',
    description: 'Час подачі вже минув. Потрібен контроль фактичного виконання.',
    title: 'Час подачі вже минув',
  },
  {
    code: 'pickup_soon',
    description: 'До часу подачі залишилося менше двох годин. Потрібен контроль готовності до виконання.',
    title: 'До подачі залишилося менше двох годин',
  },
  {
    code: 'resource_unavailable',
    compactDescription: 'Потрібно перевірити ресурс і призначити інший доступний борт.',
    description: 'Потрібно перевірити ресурс і призначити інший доступний борт. Тип проблеми: Двигун.',
    details: {
      breakdownReason: 'engine',
      driverName: 'Олег Петренко',
      vehicleBoardNumber: 'Борт 04',
      vehicleModel: 'Mercedes-Benz Sprinter',
    },
    title: 'Призначений борт більше недоступний',
    variant: 'resource',
  },
];

test('every attention reason has the expected detail and compact conditions copy', () => {
  for (const scenario of surfaceCases) {
    const reason = activeReason(scenario.code, scenario.details);
    const detail = getAttentionPresentation(reason);
    const compact = getLogistConditionsAttentionContent(reason);

    assert.equal(detail.title, scenario.title, `${scenario.code}: detail title`);
    assert.equal(detail.description, scenario.description, `${scenario.code}: detail description`);
    assert.deepEqual(compact, {
      code: scenario.code,
      description: scenario.compactDescription ?? scenario.description,
      title: scenario.title,
    }, `${scenario.code}: compact conditions content`);

    if (scenario.variant === 'driver') {
      assert.ok(detail.urgentDriverRejection, `${scenario.code}: dedicated driver detail payload`);
      assert.equal(detail.resourceUnavailable, null, `${scenario.code}: no resource payload`);
    } else if (scenario.variant === 'resource') {
      assert.equal(detail.urgentDriverRejection, null, `${scenario.code}: no driver payload`);
      assert.deepEqual(detail.resourceUnavailable, {
        breakdownReason: 'Двигун',
        description: scenario.compactDescription,
        driverName: 'Олег Петренко',
        vehicle: { name: 'Mercedes-Benz Sprinter' },
      }, `${scenario.code}: dedicated resource detail payload`);
    } else {
      assert.equal(detail.urgentDriverRejection, null, `${scenario.code}: no driver snapshot`);
      assert.equal(detail.resourceUnavailable, null, `${scenario.code}: no resource snapshot`);
    }
  }
});

test('resource detail uses a safe board fallback and conditions never expose the old assignment snapshot', () => {
  const reason = activeReason('resource_unavailable', {
    breakdownReason: 'wheel',
    vehicleBoardNumber: 'Борт 04',
    vehicleModel: 'Стандартний',
  });
  const detail = getAttentionPresentation(reason);

  assert.equal(detail.resourceUnavailable?.vehicle.name, 'Борт 04');
  assert.equal(detail.resourceUnavailable?.driverName, null);
  assert.equal(detail.resourceUnavailable?.breakdownReason, 'Колесо');
  assert.deepEqual(getLogistConditionsAttentionContent(reason), {
    code: 'resource_unavailable',
    description: 'Потрібно перевірити ресурс і призначити інший доступний борт.',
    title: 'Призначений борт більше недоступний',
  });
});

test('urgent unavailable board adds only a future pickup-soon warning, never a retrospective overdue warning', () => {
  const resourceReason = activeReason('resource_unavailable', { breakdownReason: 'engine' });
  const now = Date.parse('2026-08-31T08:00:00.000Z');
  const urgentOrder = {
    assignment: null,
    attentionReasons: [resourceReason],
    priority: 'urgent',
    scheduledAt: '2026-08-31T08:20:00.000Z',
    status: 'waiting_logist',
  };

  assert.deepEqual(
    getSynchronizedActiveAttentionReasons(urgentOrder, now).map((reason) => reason.code),
    ['resource_unavailable', 'pickup_soon'],
  );
  assert.deepEqual(
    getSynchronizedActiveAttentionReasons(
      { ...urgentOrder, scheduledAt: '2026-08-31T07:40:00.000Z' },
      now,
    ).map((reason) => reason.code),
    ['resource_unavailable'],
  );
});

test('detail and conditions screens keep their intentionally different attention layouts', async () => {
  const [detail, conditions] = await Promise.all([
    readFile(new URL('../src/features/dispatcher/DispatcherOrderDetailScreen.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/features/logist/LogistAssignmentConditionsScreen.tsx', import.meta.url), 'utf8'),
  ]);

  assert.ok(detail.includes('DriverRejectionNoticeContent'));
  assert.ok(detail.includes('ResourceUnavailableNoticeContent'));
  assert.ok(detail.includes('Попереднє призначення'));
  assert.ok(detail.includes("'Недоступний борт на момент поломки'"));
  assert.ok(detail.includes("'Недоступний борт'"));
  assert.ok(detail.includes('label="Водій зміни"'));
  assert.ok(detail.includes('resourceUnavailable.driverName ?'));
  assert.equal(detail.includes('resourceUnavailable.driverName ?? "Не вказано"'), false);
  assert.ok(detail.includes('Причина відмови:'));
  assert.ok(detail.includes('Причина несправності:'));
  assert.ok(detail.includes('showTrailingDivider={index < orderedPresentations.length - 1}'));

  assert.ok(conditions.includes('getLogistConditionsAttentionContent(reason)'));
  assert.ok(conditions.includes('index < reasons.length - 1'));
  assert.ok(conditions.includes('attentionCompactTitle'));
  assert.ok(conditions.includes('attentionCompactDescription'));
  assert.ok(conditions.includes('attentionCompactDivider'));
  assert.equal(conditions.includes('Попереднє призначення'), false);
  assert.equal(conditions.includes('Причина відмови:'), false);
  assert.equal(conditions.includes('Причина несправності:'), false);
  assert.equal(conditions.includes('vehicleModel'), false);
  assert.equal(conditions.includes('driverName'), false);
});
