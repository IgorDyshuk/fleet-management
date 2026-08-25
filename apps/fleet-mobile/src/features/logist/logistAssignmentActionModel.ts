import type { OrderDetail } from '@/services/orders/ordersModel';

import { getSynchronizedActiveAttentionReasons } from './logistAttentionModel.ts';

export type LogistAssignmentAction =
  | 'change_assignment'
  | 'confirm_assignment_review'
  | 'none'
  | 'report_in_progress_problem'
  | 'start_assignment';

export const getLogistAssignmentAction = (
  order: Pick<OrderDetail, 'assignment' | 'attentionReasons' | 'priority' | 'scheduledAt' | 'status'>,
  now = Date.now(),
): LogistAssignmentAction => {
  if (order.status === 'created' || order.status === 'waiting_logist') {
    return 'start_assignment';
  }

  if (order.status === 'in_progress') {
    return 'report_in_progress_problem';
  }

  if (order.status !== 'assigned' || !order.assignment) {
    return 'none';
  }

  if (['scheduled', 'confirmed'].includes(order.assignment.status)) {
    return getSynchronizedActiveAttentionReasons(order, now).some(
      (reason) => reason.code === 'order_changed',
    )
      ? 'confirm_assignment_review'
      : 'change_assignment';
  }

  return 'none';
};

export const logistAssignmentActionCopy: Record<LogistAssignmentAction, {
  description: string;
  label: string;
}> = {
  change_assignment: {
    description: 'Борт уже закріплено. До початку рейсу можна перевірити умови або обрати інший борт.',
    label: 'Змінити призначення',
  },
  confirm_assignment_review: {
    description: 'Дані замовлення змінилися. Підтвердьте поточний борт або змініть призначення.',
    label: 'Перевірити призначення',
  },
  none: {
    description: '',
    label: '',
  },
  report_in_progress_problem: {
    description: 'Рейс уже виконується. Звичайне переназначення недоступне.',
    label: 'Повідомити про проблему',
  },
  start_assignment: {
    description: 'Замовлення очікує вибору борта та умов виконання.',
    label: 'Почати призначення',
  },
};

export const canRunLogistAssignmentWizard = (
  order: Pick<OrderDetail, 'assignment' | 'status'>,
) => (order.status === 'created' || order.status === 'waiting_logist')
  || (order.status === 'assigned'
    && ['scheduled', 'confirmed'].includes(order.assignment?.status ?? ''));

/** A stale order version is safe to reload, but never safe to replay blindly. */
export const isOrderVersionConflict = (cause: unknown) => {
  const error = cause as { code?: string; kind?: string } | null;
  return error?.code === 'ORDER_VERSION_CONFLICT'
    || error?.code === 'VERSION_CONFLICT'
    || error?.kind === 'conflict';
};
