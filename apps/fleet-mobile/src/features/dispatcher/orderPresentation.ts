import type {
  OrderOperationType,
  OrderPriority,
  OrderServiceClass,
  OrderStatus,
} from '@/services/orders/ordersModel';
import { colors } from '@/constants/theme';
import {
  dispatcherStatusLabels,
} from './dispatcherOrdersModel';
export { formatExecutionInterval } from './dispatcherExecutionIntervalModel';
export {
  getDispatcherAssignmentContext,
  getDispatcherStatusLabel,
  isPendingDriverOrder,
} from './dispatcherOrdersModel';

export type DispatcherBadgeTone =
  | 'danger'
  | 'attention'
  | 'info'
  | 'vip'
  | 'standard'
  | 'success'
  | 'neutral';

export const dispatcherBadgeColors: Record<
  DispatcherBadgeTone,
  { background: string; foreground: string }
> = {
  attention: { background: colors.attentionAccentSoft, foreground: colors.attentionAccent },
  danger: { background: colors.dangerSoft, foreground: colors.dangerStrong },
  info: { background: colors.infoSoft, foreground: colors.info },
  neutral: { background: colors.surfaceMuted, foreground: colors.textSecondary },
  standard: { background: colors.primarySoft, foreground: colors.primaryText },
  success: { background: colors.successSoft, foreground: colors.successStrong },
  vip: { background: colors.vipSoft, foreground: colors.vipText },
};

export const getDispatcherStatusTone = (
  status: OrderStatus,
): DispatcherBadgeTone => {
  if (status === 'in_progress') return 'success';
  if (status === 'cancelled') return 'neutral';
  if (status === 'completed') return 'vip';
  if (status === 'assigned') return 'info';
  return 'neutral';
};

export const operationLabels: Record<OrderOperationType, string> = {
  cemetery_procession: 'Процесія на кладовище',
  cremation_transit: 'Транзит на кремацію',
  home_carry_out: 'Винос з дому',
  mortuary_pickup: 'Забір у морг',
};

export const statusLabels = dispatcherStatusLabels;

export const priorityLabels: Record<OrderPriority, string> = {
  planned: 'Планово',
  urgent: 'Терміново',
};

export const classLabels: Record<OrderServiceClass, string> = {
  standard: 'Стандарт',
  vip: 'VIP',
};

export const statusBanner: Record<OrderStatus, { title: string; text: string }> = {
  assigned: { title: 'Виконавців призначено.', text: 'Замовлення очікує виконання.' },
  cancelled: { title: 'Замовлення скасовано.', text: 'Подальше виконання не потрібне.' },
  completed: { title: 'Замовлення завершено.', text: 'Усі роботи за замовленням виконані.' },
  created: { title: 'Замовлення передано логісту.', text: 'Очікує обробки та призначення виконавців.' },
  in_progress: { title: 'Замовлення виконується.', text: 'Виконавці вже працюють над замовленням.' },
  waiting_logist: { title: 'Замовлення передано логісту.', text: 'Очікує обробки та призначення виконавців.' },
};

export const formatDate = (value: string) =>
  new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Kyiv' }).format(new Date(value));

export const formatDateTime = (value: string) =>
  new Intl.DateTimeFormat('uk-UA', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Kyiv' }).format(new Date(value));

export const formatTime = (value: string) =>
  new Intl.DateTimeFormat('uk-UA', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv' }).format(new Date(value));

export const formatMoney = (minor: number | null | undefined) =>
  minor == null ? 'Не вказано' : `${Math.round(minor / 100).toLocaleString('uk-UA')} грн`;

export const formatPhone = (value: string | null | undefined) => {
  if (!value) return 'Не вказано';
  const digits = value.replace(/\D/g, '').replace(/^38/, '');
  if (digits.length === 10) return `+38 (${digits.slice(0, 3)}) ${digits.slice(3, 6)} ${digits.slice(6, 8)} ${digits.slice(8)}`;
  return value;
};
