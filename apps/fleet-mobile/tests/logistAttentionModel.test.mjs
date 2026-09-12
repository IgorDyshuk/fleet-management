import assert from 'node:assert/strict';
import test from 'node:test';

import {
  attentionShortLabels,
  getAttentionAccessibilityText,
  getAttentionChangedFieldsText,
  getAttentionPresentation,
  getLatestActiveAttentionReasons,
  getPrimarySynchronizedAttentionReason,
  getSynchronizedActiveAttentionReasons,
} from '../src/features/logist/logistAttentionModel.ts';
import { getLogistQueueAttentionReason } from '../src/features/logist/logistQueueModel.ts';
import { mockOrderFixtures } from '../src/services/orders/mockOrderFixtures.ts';
import {
  formatUrgentRejectionDisplayReason,
  urgentDriverRejectionOptions,
} from '../src/services/orders/urgentRejectionPresentation.ts';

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
      driverId: 'driver-42',
      driverName: 'Олег Петренко',
      driverRejectionReason: 'order_conditions_mismatch',
      vehicleBoardNumber: 'Борт 04',
      vehicleModel: 'Mercedes-Benz Sprinter',
      vehiclePlateNumber: 'AA 4404 КХ',
    },
    resolvedAt: null,
    resolvedBy: null,
    source: 'driver',
    summary: 'старий текст не використовується для класифікації',
  });

  assert.equal(presentation.shortLabel, 'Водій відмовив');
  assert.equal(
    presentation.description,
    'Потрібно врахувати причину відмови та обрати інший доступний борт.',
  );
  assert.equal(presentation.driverComment, 'Потрібне інше оснащення');
  assert.equal(presentation.driverName, 'Олег Петренко');
  assert.equal(presentation.driverRejectionReasonLabel, 'Умови замовлення не підходять');
  assert.deepEqual(presentation.rejectedVehicle, {
    boardNumber: 'Борт 04',
    model: 'Mercedes-Benz Sprinter',
    plateNumber: 'AA 4404 КХ',
  });
  assert.deepEqual(presentation.urgentDriverRejection, {
    driverName: 'Олег Петренко',
    reason: 'Умови замовлення не підходять',
    vehicle: {
      name: 'Mercedes-Benz Sprinter',
    },
  });
  assert.match(presentation.action, /інший борт/);
});

test('an in-progress problem report has its own visible wording', () => {
  const presentation = getAttentionPresentation({
    code: 'manual_attention',
    detectedAt: '2026-08-06T10:00:00.000Z',
    details: { action: 'in_progress_problem_reported' },
    resolvedAt: null,
    resolvedBy: null,
    source: 'logist',
    summary: 'Логіст повідомив про проблему під час виконання',
  });

  assert.equal(presentation.shortLabel, 'Проблема під час виконання');
  assert.equal(presentation.title, 'Логіст повідомив про проблему під час виконання');
  assert.match(presentation.description, /Рейс залишається активним/u);
});

test('unavailable board exposes a previous-assignment snapshot and separate breakdown reason', () => {
  const unavailableReason = {
    code: 'resource_unavailable',
    detectedAt: '2026-08-06T10:00:00.000Z',
    details: {
      breakdownReason: 'accident',
      driverName: 'Олег Петренко',
      vehicleBoardNumber: 'Борт 04',
      vehicleModel: 'Mercedes-Benz Sprinter',
      vehiclePlateNumber: 'AA 4404 КХ',
    },
    resolvedAt: null,
    resolvedBy: null,
    source: 'system',
    summary: 'Борт став несправним',
  };
  const presentation = getAttentionPresentation(unavailableReason);

  assert.equal(
    presentation.description,
    'Потрібно перевірити ресурс і призначити інший доступний борт. Тип проблеми: ДТП.',
  );
  assert.deepEqual(presentation.resourceUnavailable, {
    breakdownReason: 'ДТП',
    description: 'Потрібно перевірити ресурс і призначити інший доступний борт.',
    driverName: 'Олег Петренко',
    vehicle: { name: 'Mercedes-Benz Sprinter' },
  });

  const withoutBreakdownReason = getAttentionPresentation({
    ...unavailableReason,
    details: {},
  });
  assert.deepEqual(withoutBreakdownReason.resourceUnavailable, {
    breakdownReason: null,
    description: 'Потрібно перевірити ресурс і призначити інший доступний борт.',
    driverName: null,
    vehicle: { name: null },
  });
});

test('assignment conflict presents the exact backend overlap interval for the logist', () => {
  const presentation = getAttentionPresentation({
    code: 'assignment_conflict',
    detectedAt: '2026-08-24T08:00:00.000Z',
    details: {
      conflictEndAt: '2026-08-24T08:30:00.000Z',
      conflictMinutes: 30,
      conflictStartAt: '2026-08-24T08:00:00.000Z',
      conflictingOrderId: 'order-2',
      conflictingOrderNumber: 'PF-2026-000123',
      conflictingScheduledAt: '2026-08-24T08:00:00.000Z',
      conflictingScheduledEndAt: '2026-08-24T09:30:00.000Z',
      vehicleId: 'vehicle-1',
    },
    resolvedAt: null,
    resolvedBy: null,
    source: 'system',
    summary: 'Конфлікт графіка',
  });

  assert.equal(presentation.title, 'Призначення конфліктує з графіком');
  assert.match(presentation.description, /Перетинається із замовленням PF-2026-000123/);
  assert.match(presentation.description, /Перетин: 24\.08, 11:00–11:30/);
});

test('urgent driver rejection presentation uses canonical Ukrainian labels and safe fallbacks', () => {
  for (const option of urgentDriverRejectionOptions) {
    const presentation = getAttentionPresentation({
      code: 'driver_rejected',
      detectedAt: '2026-08-06T10:00:00.000Z',
      details: {
        driverName: 'Водій A',
        driverRejectionReason: option.value,
        vehicleBoardNumber: 'Борт A',
        vehicleModel: 'Mercedes-Benz Sprinter',
      },
      resolvedAt: null,
      resolvedBy: null,
      source: 'driver',
      summary: 'Водій відмовився',
    });

    assert.equal(presentation.urgentDriverRejection?.reason, option.label, option.value);
  }

  assert.equal(
    formatUrgentRejectionDisplayReason('other', '  Потрібен автомобіль з іншим оснащенням.  '),
    'Потрібен автомобіль з іншим оснащенням.',
  );
  assert.equal(formatUrgentRejectionDisplayReason('future_reason', null), 'Причину не вказано');
});

test('urgent driver rejection keeps the immutable rejected assignment snapshot', () => {
  const presentation = getAttentionPresentation({
    code: 'driver_rejected',
    detectedAt: '2026-08-06T10:00:00.000Z',
    details: {
      driverName: 'Водій A',
      driverRejectionReason: 'cannot_arrive_on_time',
      vehicleBoardNumber: 'Борт A',
      vehicleModel: 'Mercedes-Benz Sprinter',
    },
    resolvedAt: null,
    resolvedBy: null,
    source: 'driver',
    summary: 'Водій A відмовився',
  });

  assert.deepEqual(presentation.urgentDriverRejection, {
    driverName: 'Водій A',
    reason: 'Не встигаю за часом',
    vehicle: {
      name: 'Mercedes-Benz Sprinter',
    },
  });
});

test('urgent driver timeout uses the same detail block payload with a timeout reason', () => {
  const presentation = getAttentionPresentation({
    code: 'driver_confirmation_timeout',
    detectedAt: '2026-08-06T10:00:00.000Z',
    details: {
      driverName: 'Олег Петренко',
      vehicleBoardNumber: 'Борт 04',
      vehicleModel: 'Mercedes-Benz Sprinter',
    },
    resolvedAt: null,
    resolvedBy: null,
    source: 'system',
    summary: 'Водій не відповів',
  });

  assert.deepEqual(presentation.urgentDriverRejection, {
    driverName: 'Олег Петренко',
    reason: 'Час на відповідь минув',
    vehicle: {
      name: 'Mercedes-Benz Sprinter',
    },
  });

  const classModelPresentation = getAttentionPresentation({
    code: 'driver_confirmation_timeout',
    detectedAt: '2026-08-06T10:00:00.000Z',
    details: {
      driverName: 'Олег Ткаченко',
      vehicleBoardNumber: 'Борт 06',
      vehicleModel: 'VIP',
    },
    resolvedAt: null,
    resolvedBy: null,
    source: 'system',
    summary: 'Водій не відповів',
  });

  assert.equal(classModelPresentation.urgentDriverRejection?.vehicle.name, 'Борт 06');
});

test('attention accessibility text identifies the driver only for an explicit rejection', () => {
  const rejected = {
    code: 'driver_rejected',
    detectedAt: '2026-08-06T10:00:00.000Z',
    details: {
      driverName: 'Олег Петренко',
      driverRejectionReason: 'other',
    },
    resolvedAt: null,
    resolvedBy: null,
    source: 'driver',
    summary: 'Водій відмовився',
  };
  assert.match(getAttentionAccessibilityText([rejected]), /Водій: Олег Петренко/);

  const timeout = getAttentionPresentation({
    ...rejected,
    code: 'driver_confirmation_timeout',
    details: { driverName: 'Олег Петренко' },
    source: 'system',
  });
  assert.equal(timeout.driverName, 'Олег Петренко');

  const unavailable = getAttentionPresentation({
    ...rejected,
    code: 'resource_unavailable',
    details: { driverName: 'Олег Петренко', breakdownReason: 'engine' },
    source: 'system',
  });
  assert.equal(unavailable.driverName, 'Олег Петренко');
});

test('changed order fields are presented from mock strings and HTTP arrays', () => {
  const base = {
    code: 'order_changed',
    detectedAt: '2026-08-06T10:00:00.000Z',
    resolvedAt: null,
    resolvedBy: null,
    source: 'dispatcher',
    summary: 'Критичні дані змінилися',
  };

  assert.equal(
    getAttentionChangedFieldsText({
      ...base,
      details: { changedFields: 'scheduledAt, pickupAddress' },
    }),
    'Змінено: Час виконання, Адреса подачі',
  );
  assert.equal(
    getAttentionChangedFieldsText({
      ...base,
      details: { changedFields: ['destinationAddress', 'serviceClass'] },
    }),
    'Змінено: Адреса доставки, Клас обслуговування',
  );
});

test('unknown changed order fields remain visible instead of being dropped', () => {
  assert.equal(
    getAttentionChangedFieldsText({
      code: 'order_changed',
      detectedAt: '2026-08-06T10:00:00.000Z',
      details: { changedFields: ['futureField'] },
      resolvedAt: null,
      resolvedBy: null,
      source: 'dispatcher',
      summary: 'Критичні дані змінилися',
    }),
    'Змінено: futureField',
  );
});

test('changed order details include before and after values when the reason provides changes', () => {
  assert.equal(
    getAttentionChangedFieldsText({
      code: 'order_changed',
      detectedAt: '2026-08-06T10:00:00.000Z',
      details: {
        changedFields: ['scheduledAt', 'destinationAddress'],
        changes: [
          {
            field: 'scheduledAt',
            before: '2026-08-10T08:30:00.000Z',
            after: '2026-08-10T09:00:00.000Z',
          },
          {
            field: 'destinationAddress',
            before: 'Стара адреса',
            after: 'Нова адреса',
          },
        ],
      },
      resolvedAt: null,
      resolvedBy: null,
      source: 'dispatcher',
      summary: 'Критичні дані змінилися',
    }),
    'Змінено:\n• Час виконання: 10.08.2026 11:30 → 10.08.2026 12:00\n• Адреса доставки: Стара адреса → Нова адреса',
  );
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

test('cards and detail blocks use the same synchronized reason for every attention code', () => {
  const now = Date.parse('2026-08-10T09:00:00.000Z');

  for (const order of mockOrderFixtures.filter((item) => item.id.startsWith('mock-attention-'))) {
    const detailReasons = getSynchronizedActiveAttentionReasons(order, now);
    const cardReason = getLogistQueueAttentionReason(order, now);
    const primaryDetailReason = getPrimarySynchronizedAttentionReason(order, now);

    assert.equal(cardReason?.code, primaryDetailReason?.code, order.id);
    assert.equal(
      cardReason === null ? detailReasons.length === 0 : detailReasons.some((reason) => reason.code === cardReason.code),
      true,
      order.id,
    );
  }
});

test('synchronized detail projection promotes stale soon to overdue and derives missing time reasons', () => {
  const staleSoon = {
    ...mockOrderFixtures.find((order) => order.id === 'mock-attention-soon'),
    status: 'waiting_logist',
    priority: 'planned',
    scheduledAt: '2026-08-10T08:30:00.000Z',
  };
  const missingReason = {
    ...staleSoon,
    attentionReasons: [],
    scheduledAt: '2026-08-10T10:00:00.000Z',
  };

  assert.equal(
    getSynchronizedActiveAttentionReasons(staleSoon, Date.parse('2026-08-10T09:00:00.000Z'))[0]?.code,
    'pickup_overdue',
  );
  assert.equal(
    getSynchronizedActiveAttentionReasons(missingReason, Date.parse('2026-08-10T09:00:00.000Z'))[0]?.code,
    'pickup_soon',
  );
});

test('synchronized projection removes stale overdue as soon as dispatcher moves pickup forward', () => {
  const now = Date.parse('2026-08-10T09:00:00.000Z');
  const staleOverdue = {
    ...mockOrderFixtures.find((item) => item.id === 'mock-order-1247'),
    priority: 'planned',
    assignment: null,
    status: 'waiting_logist',
    scheduledAt: '2026-08-10T12:30:00.000Z',
    attentionReasons: [{
      code: 'pickup_overdue',
      detectedAt: '2026-08-10T08:35:00.000Z',
      details: { overdueMinutes: 25 },
      resolvedAt: null,
      resolvedBy: null,
      source: 'system',
      summary: 'Час подачі вже минув',
    }],
  };
  const movedIntoSoonWindow = {
    ...staleOverdue,
    scheduledAt: '2026-08-10T10:00:00.000Z',
  };

  assert.deepEqual(getSynchronizedActiveAttentionReasons(staleOverdue, now), []);
  assert.deepEqual(
    getSynchronizedActiveAttentionReasons(movedIntoSoonWindow, now).map((reason) => reason.code),
    ['pickup_soon'],
  );
});

test('pickup soon requires an unassigned order, while overdue remains visible after assignment', () => {
  const now = Date.parse('2026-08-10T09:00:00.000Z');
  const withinTwoHours = {
    ...mockOrderFixtures.find((item) => item.id === 'mock-attention-soon'),
    attentionReasons: [],
    priority: 'planned',
    scheduledAt: '2026-08-10T10:00:00.000Z',
    status: 'waiting_logist',
  };
  const assigned = {
    ...withinTwoHours,
    status: 'assigned',
    assignment: { status: 'scheduled' },
  };
  const awaitingDriver = {
    ...assigned,
    assignment: { status: 'pending_driver' },
  };
  const overdueAssigned = {
    ...assigned,
    scheduledAt: '2026-08-10T08:30:00.000Z',
  };

  assert.deepEqual(
    getSynchronizedActiveAttentionReasons(withinTwoHours, now).map((reason) => reason.code),
    ['pickup_soon'],
  );
  assert.deepEqual(getSynchronizedActiveAttentionReasons(assigned, now), []);
  assert.deepEqual(
    getSynchronizedActiveAttentionReasons(awaitingDriver, now).map((reason) => reason.code),
    ['pickup_soon'],
  );
  assert.deepEqual(
    getSynchronizedActiveAttentionReasons(overdueAssigned, now).map((reason) => reason.code),
    ['pickup_overdue'],
  );
});

test('synchronized projection keeps overdue together with an independent order change and prioritizes overdue', () => {
  const order = {
    ...mockOrderFixtures.find((item) => item.id === 'mock-order-1247'),
    priority: 'planned',
    scheduledAt: '2026-08-10T08:30:00.000Z',
    status: 'assigned',
    attentionReasons: [
      {
        code: 'order_changed',
        detectedAt: '2026-08-10T08:45:00.000Z',
        details: { changedFields: ['scheduledAt'] },
        resolvedAt: null,
        resolvedBy: null,
        source: 'dispatcher',
        summary: 'Критичні дані замовлення змінилися після призначення',
      },
    ],
  };
  const reasons = getSynchronizedActiveAttentionReasons(order, Date.parse('2026-08-10T09:00:00.000Z'));

  assert.deepEqual(reasons.map((reason) => reason.code), ['pickup_overdue', 'order_changed']);
  assert.equal(getPrimarySynchronizedAttentionReason(order, Date.parse('2026-08-10T09:00:00.000Z'))?.code, 'pickup_overdue');
});

test('unavailable board keeps secondary pickup attention in the detail projection', () => {
  const order = {
    ...mockOrderFixtures.find((item) => item.id === 'mock-attention-soon'),
    activeVehicleShift: null,
    assignedVehicle: null,
    assignment: null,
    attentionReasons: [
      {
        code: 'resource_unavailable',
        detectedAt: '2026-08-10T08:00:00.000Z',
        details: {
          breakdownReason: 'engine',
          driverName: 'Олег Петренко',
          vehicleModel: 'Mercedes-Benz Sprinter',
        },
        resolvedAt: null,
        resolvedBy: null,
        source: 'system',
        summary: 'Борт став несправним',
      },
    ],
    priority: 'urgent',
    scheduledAt: '2026-08-10T09:30:00.000Z',
    status: 'waiting_logist',
  };

  const reasons = getSynchronizedActiveAttentionReasons(
    order,
    Date.parse('2026-08-10T08:00:00.000Z'),
  );

  assert.deepEqual(reasons.map((reason) => reason.code), ['resource_unavailable', 'pickup_soon']);
});

test('synchronized projection never exposes pickup_soon and pickup_overdue together', () => {
  const order = {
    ...mockOrderFixtures.find((item) => item.id === 'mock-attention-soon'),
    attentionReasons: [
      {
        code: 'pickup_soon',
        detectedAt: '2026-08-10T08:00:00.000Z',
        details: null,
        resolvedAt: null,
        resolvedBy: null,
        source: 'system',
        summary: 'Скоро час подачі',
      },
      {
        code: 'pickup_overdue',
        detectedAt: '2026-08-10T09:00:00.000Z',
        details: null,
        resolvedAt: null,
        resolvedBy: null,
        source: 'system',
        summary: 'Час подачі вже минув',
      },
    ],
    scheduledAt: '2026-08-10T08:30:00.000Z',
  };

  assert.deepEqual(
    getSynchronizedActiveAttentionReasons(order, Date.parse('2026-08-10T09:05:00.000Z')).map((reason) => reason.code),
    ['pickup_overdue'],
  );
});

test('attention accessibility keeps every active reason while the card uses one primary badge', () => {
  const reasons = getSynchronizedActiveAttentionReasons({
    ...mockOrderFixtures.find((item) => item.id === 'mock-order-1247'),
    priority: 'planned',
    scheduledAt: '2026-08-10T08:30:00.000Z',
    status: 'assigned',
    attentionReasons: [{
      code: 'order_changed',
      detectedAt: '2026-08-10T08:45:00.000Z',
      details: { changedFields: ['scheduledAt'] },
      resolvedAt: null,
      resolvedBy: null,
      source: 'dispatcher',
      summary: 'Критичні дані замовлення змінилися після призначення',
    }],
  }, Date.parse('2026-08-10T09:00:00.000Z'));
  const accessibility = getAttentionAccessibilityText(reasons);

  assert.match(accessibility, /Час подачі вже минув/);
  assert.match(accessibility, /Критичні дані замовлення змінилися/);
  assert.equal(reasons[0]?.code, 'pickup_overdue');
});
