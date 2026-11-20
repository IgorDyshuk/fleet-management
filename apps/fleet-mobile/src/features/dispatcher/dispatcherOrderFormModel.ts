import type { CreateOrderPayload } from './createOrderAttempt.ts';
import type { OrderDetail, OrderOperationType } from '../../services/orders/ordersModel.ts';
import { isCompleteUkrainianPhone, normalizeUkrainianPhone } from '../../components/ukrainianPhone.ts';

export type Form = {
  clientPrice: string;
  customerName: string;
  customerPhone: string;
  destinationAddress: string;
  comment: string;
  operationType: OrderOperationType | null;
  pickupAddress: string;
  priority: OrderDetail['priority'];
  scheduledDate: string;
  scheduledTime: string;
  serviceClass: OrderDetail['serviceClass'];
  weight: string;
};

export type FormErrors = Partial<Record<keyof Form, string>>;

export const createEmptyForm = (): Form => {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return {
    clientPrice: '',
    comment: '',
    customerName: '',
    customerPhone: '',
    destinationAddress: '',
    operationType: null,
    pickupAddress: '',
    priority: 'urgent',
    scheduledDate: `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${String(now.getFullYear()).slice(-2)}`,
    scheduledTime: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
    serviceClass: 'standard',
    weight: '',
  };
};

export const getFormErrors = (form: Form, creating: boolean): FormErrors => {
  const errors: FormErrors = {};
  const date = form.scheduledDate.match(/^(\d{2})\.(\d{2})\.(\d{2})$/);
  const time = form.scheduledTime.match(/^(\d{2}):(\d{2})$/);
  const day = date ? Number(date[1]) : 0;
  const month = date ? Number(date[2]) : 0;
  const year = date ? 2000 + Number(date[3]) : 0;
  const scheduledDate = date ? new Date(year, month - 1, day) : null;
  if (!date || !scheduledDate || scheduledDate.getFullYear() !== year || scheduledDate.getMonth() !== month - 1 || scheduledDate.getDate() !== day) {
    errors.scheduledDate = 'Оберіть коректну дату виконання.';
  }
  if (!time || Number(time[1]) > 23 || Number(time[2]) > 59) {
    errors.scheduledTime = 'Оберіть коректний час подачі.';
  }
  if (!form.pickupAddress.trim()) errors.pickupAddress = 'Вкажіть адресу подачі.';
  if (!form.destinationAddress.trim()) errors.destinationAddress = 'Вкажіть адресу доставки.';
  if (!form.customerName.trim()) errors.customerName = 'Вкажіть ім’я замовника.';
  if (!isCompleteUkrainianPhone(form.customerPhone)) {
    errors.customerPhone = 'Вкажіть коректний український номер, наприклад +38 (067) 123 45 67.';
  }
  if (!form.operationType) errors.operationType = 'Оберіть тип операції.';

  const price = Number(form.clientPrice.replace(',', '.'));
  if (!form.clientPrice.trim() || !Number.isFinite(price) || price <= 0) {
    errors.clientPrice = 'Вкажіть ціну більше нуля.';
  }
  const weight = form.weight.trim() ? Number(form.weight.replace(',', '.')) : null;
  const hasValidWeight = weight !== null && Number.isFinite(weight) && weight > 0;
  if ((creating && !hasValidWeight) || (!creating && weight !== null && !hasValidWeight)) {
    errors.weight = creating ? 'Вкажіть вагу більше нуля.' : 'Вага має бути числом більше нуля.';
  }
  return errors;
};

/** Call after getFormErrors; shared by mobile and browser creation. */
export const toCreateOrderPayload = (form: Form): CreateOrderPayload => {
  const date = form.scheduledDate.match(/^(\d{2})\.(\d{2})\.(\d{2})$/)!;
  const time = form.scheduledTime.match(/^(\d{2}):(\d{2})$/)!;
  return {
    clientPriceMinor: Math.round(Number(form.clientPrice.replace(',', '.')) * 100),
    customerName: form.customerName.trim(),
    customerPhone: normalizeUkrainianPhone(form.customerPhone)!,
    deceasedWeightKg: Number(form.weight.replace(',', '.')),
    destinationAddress: form.destinationAddress.trim(),
    dispatcherComment: form.comment.trim() || null,
    operationType: form.operationType!,
    pickupAddress: form.pickupAddress.trim(),
    priority: form.priority,
    scheduledAt: new Date(`20${date[3]}-${date[2]}-${date[1]}T${time[1]}:${time[2]}:00`).toISOString(),
    serviceClass: form.serviceClass,
  };
};

export const toForm = (order: OrderDetail): Form => {
  const scheduled = new Date(order.scheduledAt);
  const pad = (value: number) => String(value).padStart(2, '0');
  return {
    clientPrice: order.clientPriceMinor ? String(order.clientPriceMinor / 100) : '',
    comment: order.dispatcherComment ?? '',
    customerName: order.customerName ?? '',
    customerPhone: order.customerPhone ?? '',
    destinationAddress: order.destinationAddress,
    operationType: order.operationType,
    pickupAddress: order.pickupAddress,
    priority: order.priority,
    scheduledDate: `${pad(scheduled.getDate())}.${pad(scheduled.getMonth() + 1)}.${String(scheduled.getFullYear()).slice(-2)}`,
    scheduledTime: `${pad(scheduled.getHours())}:${pad(scheduled.getMinutes())}`,
    serviceClass: order.serviceClass,
    weight: order.deceasedWeightKg == null ? '' : String(order.deceasedWeightKg),
  };
};

