import { toCreateOrderPayload, toForm, type Form } from '../../../../fleet-mobile/src/features/dispatcher/dispatcherOrderFormModel.ts';
import type { OrderDetail } from './domain';
import type { DispatcherEditService } from './readOnlyOrders';

export const isOrderVersionConflict = (cause: unknown) => {
  const error = cause as { code?: string; kind?: string } | null;
  return error?.code === 'ORDER_VERSION_CONFLICT' || error?.code === 'VERSION_CONFLICT' || error?.kind === 'conflict';
};

export async function saveEditedOrder(service: DispatcherEditService, baseline: OrderDetail, form: Form) {
  const initialForm = toForm(baseline);
  const input = {
    ...toCreateOrderPayload(form),
    scheduledAt: form.scheduledDate === initialForm.scheduledDate && form.scheduledTime === initialForm.scheduledTime
      ? baseline.scheduledAt : toCreateOrderPayload(form).scheduledAt,
    deceasedWeightKg: form.weight.trim() ? Number(form.weight.replace(',', '.')) : null,
    dispatcherComment: form.comment.trim(),
    expectedVersion: baseline.version ?? 1,
  };
  try {
    return await service.updateOrder(baseline.id, input);
  } catch (cause) {
    if (!isOrderVersionConflict(cause)) throw cause;
    const latest = await service.getOrder(baseline.id);
    const latestForm = toForm(latest);
    if (!Object.entries(initialForm).every(([key, value]) => value === latestForm[key as keyof Form])) throw cause;
    return service.updateOrder(baseline.id, { ...input, expectedVersion: latest.version ?? 1 });
  }
}
