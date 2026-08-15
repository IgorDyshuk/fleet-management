import type { OrderHistoryValue } from '../../services/orders/ordersModel.ts';

const attentionReasonHistoryTitles: Record<string, string> = {
  assignment_conflict: 'Призначення конфліктує з графіком',
  driver_confirmation_timeout: 'Водій не підтвердив готовність',
  driver_rejected: 'Водій не прийняв термінове замовлення',
  manual_attention: 'Попереднє призначення завершено',
  order_changed: 'Критичні дані замовлення змінилися',
  pickup_overdue: 'Час подачі вже минув',
  pickup_soon: 'До подачі залишилося менше двох годин',
  resource_unavailable: 'Призначений борт більше недоступний',
};

/** Converts stable backend audit codes into the human wording used in history UI. */
export const formatAttentionReasonHistoryValue = (value: OrderHistoryValue) => {
  if (value == null || value === '') return 'Не вказано';
  const formatCode = (code: string) => attentionReasonHistoryTitles[code] ?? code;
  if (Array.isArray(value)) return value.length > 0 ? value.map(formatCode).join(', ') : 'Не вказано';
  return typeof value === 'string' ? formatCode(value) : String(value);
};
