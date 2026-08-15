import assert from 'node:assert/strict';
import test from 'node:test';

import { formatAttentionReasonHistoryValue } from '../src/features/dispatcher/orderHistoryAttentionPresentation.ts';

test('history presents every known attention reason in human language', () => {
  const titles = {
    assignment_conflict: 'Призначення конфліктує з графіком',
    driver_confirmation_timeout: 'Водій не підтвердив готовність',
    driver_rejected: 'Водій не прийняв термінове замовлення',
    manual_attention: 'Попереднє призначення завершено',
    order_changed: 'Критичні дані замовлення змінилися',
    pickup_overdue: 'Час подачі вже минув',
    pickup_soon: 'До подачі залишилося менше двох годин',
    resource_unavailable: 'Призначений борт більше недоступний',
  };

  for (const [code, title] of Object.entries(titles)) {
    assert.equal(formatAttentionReasonHistoryValue(code), title);
  }
  assert.equal(formatAttentionReasonHistoryValue(null), 'Не вказано');
});

test('history keeps an unknown attention reason visible for diagnosis', () => {
  assert.equal(formatAttentionReasonHistoryValue('future_attention_reason'), 'future_attention_reason');
});
