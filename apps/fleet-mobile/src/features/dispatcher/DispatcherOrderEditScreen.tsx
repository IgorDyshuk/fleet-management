import { router, useLocalSearchParams } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSharedValue, withTiming } from 'react-native-reanimated';

import { MobileWorkspaceTabBar, type MobileWorkspaceTab } from '@/components/navigation/MobileWorkspaceTabBar';
import { colors, shadows } from '@/constants/theme';
import { UkrainianPhoneInput } from '@/components/UkrainianPhoneInput';
import {
  isCompleteUkrainianPhone,
  normalizeUkrainianPhone,
} from '@/components/ukrainianPhone';
import {
  type CreateOrderInput,
  type OrderDetail,
  type OrderOperationType,
  type OrderOperationTypeOption,
  type UpdateOrderInput,
} from '@/services/orders/ordersModel';
import { useAppServices } from '@/state/AppServicesProvider';
import { useOrders } from '@/state/OrdersProvider';
import { ConfirmModal } from '@/features/driver/components/ConfirmModal';
import { getDispatcherOrderEditFallbackHref } from '@/features/workspaceBackNavigation';

import {
  type CreateOrderAttempt,
  type CreateOrderPayload,
  resolveCreateOrderAttempt,
} from './createOrderAttempt';

import {
  classLabels,
  dispatcherBadgeColors,
  operationLabels,
  priorityLabels,
} from './orderPresentation';

type Form = {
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

type FormErrors = Partial<Record<keyof Form, string>>;

type EditConfirmation = 'cancel' | 'leave' | 'save' | null;

type FormMode = 'create' | 'edit';

const toForm = (order: OrderDetail): Form => {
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

const createEmptyForm = (): Form => {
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

const parseDispatcherDate = (value: string) => {
  const parts = value.match(/^(\d{2})\.(\d{2})\.(\d{2})$/);
  if (!parts) return new Date();
  const date = new Date(2000 + Number(parts[3]), Number(parts[2]) - 1, Number(parts[1]));
  return Number.isNaN(date.getTime()) ? new Date() : date;
};

const formatDispatcherDate = (date: Date) =>
  `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getFullYear()).slice(-2)}`;

const parseDispatcherTime = (value: string) => {
  const parts = value.match(/^(\d{2}):(\d{2})$/);
  return parts ? { hour: Number(parts[1]), minute: Number(parts[2]) } : { hour: 9, minute: 0 };
};

const formatDispatcherTime = (hour: number, minute: number) =>
  `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

const hasSameEditableValues = (left: OrderDetail, right: OrderDetail) => {
  const leftForm = toForm(left);
  const rightForm = toForm(right);
  return Object.entries(leftForm).every(([key, value]) =>
    value === rightForm[key as keyof Form]);
};

const isOrderVersionConflict = (cause: unknown) => {
  const error = cause as { code?: string; kind?: string };
  return error.code === 'ORDER_VERSION_CONFLICT'
    || error.code === 'VERSION_CONFLICT'
    || error.kind === 'conflict';
};

const getFormErrors = (form: Form, creating: boolean): FormErrors => {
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

export function DispatcherOrderEditScreen() {
  return <DispatcherOrderFormScreen mode="edit" />;
}

export function DispatcherOrderCreateScreen() {
  return <DispatcherOrderFormScreen mode="create" />;
}

function DispatcherOrderFormScreen({ mode }: { mode: FormMode }) {
  const creating = mode === 'create';
  const { ordersService } = useAppServices();
  const { createOrder, getOrder, updateOrder } = useOrders();
  const { orderId } = useLocalSearchParams<{ orderId?: string }>();
  const insets = useSafeAreaInsets();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [initialCreateForm] = useState<Form | null>(() => creating ? createEmptyForm() : null);
  const [form, setForm] = useState<Form | null>(() => initialCreateForm);
  const [fieldErrors, setFieldErrors] = useState<FormErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [operationTypeOptions, setOperationTypeOptions] = useState<OrderOperationTypeOption[]>([]);
  const [operationTypesError, setOperationTypesError] = useState<string | null>(null);
  const [operationTypesLoading, setOperationTypesLoading] = useState(true);
  const [versionConflict, setVersionConflict] = useState(false);
  const [loading, setLoading] = useState(!creating);
  const [saving, setSaving] = useState(false);
  const [calendarVisible, setCalendarVisible] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(() => new Date());
  const [timePickerVisible, setTimePickerVisible] = useState(false);
  const [draftTime, setDraftTime] = useState({ hour: 9, minute: 0 });
  const [confirmation, setConfirmation] = useState<EditConfirmation>(null);
  const [pendingSave, setPendingSave] = useState<(() => Promise<void>) | null>(
    null,
  );
  const [isLeaving, setIsLeaving] = useState(false);
  const pendingNavigationRef = useRef<(() => void) | null>(null);
  const leaveAfterConfirmationRef = useRef(false);
  const createAttemptRef = useRef<CreateOrderAttempt | null>(null);

  const load = useCallback(async () => {
    if (creating) return;
    if (!orderId) return;
    setLoading(true);
    setError(null);
    setFieldErrors({});
    setVersionConflict(false);
    try {
      const current = await getOrder(orderId);
      setOrder(current);
      setForm(toForm(current));
    } catch {
      setError('Не вдалося завантажити замовлення.');
    } finally {
      setLoading(false);
    }
  }, [creating, getOrder, orderId]);
  // The route parameter may change while this screen remains mounted.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (!creating) void load(); }, [creating, load]);

  useEffect(() => {
    let active = true;
    void ordersService.listOperationTypes().then((options) => {
      if (!active) return;
      setOperationTypeOptions(options);
      setOperationTypesError(
        options.length === 0 ? 'На сервері немає активних типів операцій.' : null,
      );
    }).catch(() => {
      if (!active) return;
      setOperationTypeOptions([]);
      setOperationTypesError('Не вдалося завантажити типи операцій із сервера.');
    }).finally(() => {
      if (active) setOperationTypesLoading(false);
    });
    return () => { active = false; };
  }, [ordersService]);

  const criticalChanged = useMemo(() => {
    if (creating || !order || !form) return false;
    const initial = toForm(order);
    return ['priority', 'serviceClass', 'scheduledDate', 'scheduledTime', 'pickupAddress', 'destinationAddress', 'operationType', 'weight', 'clientPrice', 'comment']
      .some((key) => form[key as keyof Form] !== initial[key as keyof Form]);
  }, [creating, form, order]);

  const hasUnsavedChanges = useMemo(() => {
    if (!form) return false;
    if (creating) return Object.entries(form).some(([key, value]) => value !== initialCreateForm?.[key as keyof Form]);
    if (!order) return false;
    return Object.entries(form).some(([key, value]) =>
      value !== toForm(order)[key as keyof Form],
    );
  }, [creating, form, initialCreateForm, order]);
  const shouldConfirmExit = creating || hasUnsavedChanges;

  const leaveScreen = useCallback((navigate: () => void) => {
    // The navigation guard must be disabled in a committed render before a
    // route removal starts. Otherwise it can see the old form snapshot and
    // briefly open the "leave without saving" confirmation after a save.
    pendingNavigationRef.current = navigate;
    setIsLeaving(true);
  }, []);

  const returnToParent = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace(getDispatcherOrderEditFallbackHref(
      creating ? undefined : orderId,
    ));
  }, [creating, orderId]);

  useEffect(() => {
    if (!isLeaving || !pendingNavigationRef.current) return;
    const navigate = pendingNavigationRef.current;
    pendingNavigationRef.current = null;
    const frame = requestAnimationFrame(navigate);
    return () => cancelAnimationFrame(frame);
  }, [isLeaving]);

  const update = <Key extends keyof Form>(key: Key, value: Form[Key]) => {
    setError(null);
    setVersionConflict(false);
    setFieldErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
    setForm((current) => current ? { ...current, [key]: value } : current);
  };

  const openCalendar = useCallback(() => {
    const selected = parseDispatcherDate(form?.scheduledDate ?? '');
    setCalendarMonth(new Date(selected.getFullYear(), selected.getMonth(), 1));
    setCalendarVisible(true);
  }, [form?.scheduledDate]);

  const openTimePicker = useCallback(() => {
    setDraftTime(parseDispatcherTime(form?.scheduledTime ?? ''));
    setTimePickerVisible(true);
  }, [form?.scheduledTime]);

  const requestLeave = useCallback(() => {
    if (!shouldConfirmExit) {
      leaveScreen(returnToParent);
      return;
    }
    setConfirmation('leave');
  }, [leaveScreen, returnToParent, shouldConfirmExit]);

  usePreventRemove(shouldConfirmExit && !isLeaving, () => {
    setConfirmation('leave');
  });

  const requestCancel = useCallback(() => {
    setConfirmation('cancel');
  }, []);

  const save = useCallback(async () => {
    if ((!creating && !order) || !form || saving || versionConflict) return;
    if (operationTypesLoading) {
      setError('Зачекайте, поки завантажаться типи операцій.');
      return;
    }
    const formErrors = getFormErrors(form, creating);
    if (Object.keys(formErrors).length > 0) {
      setFieldErrors(formErrors);
      setError('Перевірте поля, позначені червоним.');
      return;
    }
    const date = form.scheduledDate.match(/^(\d{2})\.(\d{2})\.(\d{2})$/)!;
    const time = form.scheduledTime.match(/^(\d{2}):(\d{2})$/)!;
    const price = Number(form.clientPrice.replace(',', '.'));
    const weight = form.weight.trim() ? Number(form.weight.replace(',', '.')) : null;
    if (!operationTypeOptions.some((option) => option.code === form.operationType)) {
      setError('Оберіть доступний тип операції зі списку сервера.');
      return;
    }
    const operationType = form.operationType!;
    const scheduledAt = new Date(`20${date[3]}-${date[2]}-${date[1]}T${time[1]}:${time[2]}:00`).toISOString();
    const submit = async () => {
      setSaving(true); setError(null); setVersionConflict(false);
      try {
        if (creating) {
          const payload: CreateOrderPayload = {
            clientPriceMinor: Math.round(price * 100), customerName: form.customerName.trim(), customerPhone: normalizeUkrainianPhone(form.customerPhone)!,
            deceasedWeightKg: weight!, destinationAddress: form.destinationAddress.trim(), dispatcherComment: form.comment.trim() || null,
            operationType, pickupAddress: form.pickupAddress.trim(), priority: form.priority, scheduledAt, serviceClass: form.serviceClass,
          };
          const attempt = resolveCreateOrderAttempt(createAttemptRef.current, payload);
          createAttemptRef.current = attempt;
          const input: CreateOrderInput = {
            ...payload,
            idempotencyKey: attempt.idempotencyKey,
          };
          const createdOrder = await createOrder(input);
          leaveScreen(() => router.replace(`/(app)/dispatcher/orders/${createdOrder.id}`));
          return;
        }
        const input: UpdateOrderInput = {
          clientPriceMinor: Math.round(price * 100),
          customerName: form.customerName.trim(), customerPhone: normalizeUkrainianPhone(form.customerPhone)!, deceasedWeightKg: weight,
          destinationAddress: form.destinationAddress.trim(), dispatcherComment: form.comment.trim(), expectedVersion: order!.version ?? 1,
          operationType, pickupAddress: form.pickupAddress.trim(), priority: form.priority, scheduledAt, serviceClass: form.serviceClass,
        };
        let updatedOrder: OrderDetail;
        try {
          updatedOrder = await updateOrder(order!.id, input);
        } catch (cause) {
          if (!isOrderVersionConflict(cause)) throw cause;

          // A server worker may have only added or resolved an attention reason
          // (for example pickup_overdue), which advances the version without
          // changing dispatcher-editable values. Rebase and retry once so the
          // dispatcher does not have to re-enter the intended schedule.
          const latestOrder = await getOrder(order!.id);
          if (!hasSameEditableValues(order!, latestOrder)) throw cause;
          updatedOrder = await updateOrder(order!.id, {
            ...input,
            expectedVersion: latestOrder.version ?? 1,
          });
        }
        setOrder(updatedOrder);
        setForm(toForm(updatedOrder));
        leaveScreen(returnToParent);
      } catch (cause) {
        if (isOrderVersionConflict(cause)) {
          setVersionConflict(true);
          setError('Замовлення отримало нову версію. Оновіть версію та повторіть збереження — ваші зміни залишаться у формі.');
        } else {
          setError(cause instanceof Error ? cause.message : 'Не вдалося зберегти зміни.');
        }
      } finally { setSaving(false); }
    };
    setPendingSave(() => submit);
    setConfirmation('save');
  }, [createOrder, creating, form, getOrder, leaveScreen, operationTypeOptions, operationTypesLoading, order, returnToParent, saving, updateOrder, versionConflict]);

  const refreshAfterVersionConflict = useCallback(() => {
    if (!orderId) return;
    void (async () => {
      setSaving(true);
      try {
        const latestOrder = await getOrder(orderId);
        setOrder(latestOrder);
        setVersionConflict(false);
        setError(null);
      } catch {
        setError('Не вдалося оновити версію замовлення. Спробуйте ще раз.');
      } finally {
        setSaving(false);
      }
    })();
  }, [getOrder, orderId]);

  const confirmAction = useCallback(() => {
    if (!confirmation || leaveAfterConfirmationRef.current) return;
    if (confirmation === 'save') {
      setConfirmation(null);
      void pendingSave?.();
      return;
    }
    // The native sheet owns its closing animation. Starting a stack pop on
    // the next frame interrupts that animation and can stall the transition.
    leaveAfterConfirmationRef.current = true;
    setConfirmation(null);
  }, [confirmation, pendingSave]);

  const handleConfirmationClosed = useCallback(() => {
    if (!leaveAfterConfirmationRef.current) return;
    leaveAfterConfirmationRef.current = false;
    leaveScreen(returnToParent);
  }, [leaveScreen, returnToParent]);

  return <SafeAreaView edges={['top']} style={styles.safe}><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.safe}>
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 28 + insets.bottom }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View style={styles.header}><Pressable accessibilityLabel="Назад" onPress={requestLeave} style={styles.back}><Text style={styles.backText}>‹</Text></Pressable><Text pointerEvents="none" style={styles.title}>{creating ? 'Нове замовлення' : 'Редагувати'}</Text></View>
      {loading ? <State title="Завантажуємо замовлення" /> : error && !form ? <State action="Спробувати ще раз" onAction={() => void load()} title={error} /> : form && (creating || order) ? <>
        {!creating ? <Text style={styles.number}>{order!.orderNumber}</Text> : <Text style={styles.createHint}>Заповніть дані для передачі замовлення логісту.</Text>}
        <Section title="Основне"><Choices label="Терміновість" options={['urgent', 'planned'] as const} value={form.priority} labels={priorityLabels} onChange={(v) => update('priority', v)} /><Choices label="Клас обслуговування" options={['standard', 'vip'] as const} value={form.serviceClass} labels={classLabels} onChange={(v) => update('serviceClass', v)} /><View style={[styles.dateTimeRow, { marginTop: 10 }]}><DateField error={fieldErrors.scheduledDate} value={form.scheduledDate} onPress={openCalendar} /><TimeField error={fieldErrors.scheduledTime} value={form.scheduledTime} onPress={openTimePicker} /></View></Section>
        <Section title="Маршрут"><Field autoCapitalize="words" autoCorrect error={fieldErrors.pickupAddress} label="Адреса подачі" spellCheck textContentType="fullStreetAddress" value={form.pickupAddress} onChangeText={(v) => update('pickupAddress', v)} placeholder="Введіть адресу подачі" /><Field error={fieldErrors.destinationAddress} label="Адреса доставки" value={form.destinationAddress} onChangeText={(v) => update('destinationAddress', v)} placeholder="Введіть адресу доставки" /></Section>
        <Section title="Клієнт"><Field error={fieldErrors.customerName} label="Ім’я замовника" value={form.customerName} onChangeText={(v) => update('customerName', v)} placeholder="Введіть ім’я" /><View style={styles.field}><UkrainianPhoneInput error={fieldErrors.customerPhone} label="Телефон" required value={form.customerPhone} variant="form" onChangeText={(v) => update('customerPhone', v)} /></View></Section>
        <Section title="Деталі"><OperationSelect error={operationTypesError} validationError={fieldErrors.operationType} loading={operationTypesLoading} options={operationTypeOptions} value={form.operationType} onChange={(v) => update('operationType', v)} /><Field error={fieldErrors.weight} label="Вага покійного, кг" value={form.weight} onChangeText={(v) => update('weight', v)} keyboardType="decimal-pad" placeholder="Наприклад, 85" /><Field error={fieldErrors.clientPrice} label="Ціна для клієнта, грн" value={form.clientPrice} onChangeText={(v) => update('clientPrice', v)} keyboardType="decimal-pad" placeholder="Введіть ціну" /><Field label="Коментар" required={false} value={form.comment} onChangeText={(v) => update('comment', v)} multiline placeholder="Поверх, ліфт, умови винесення…" /></Section>
        {error ? <View style={{ gap: 8 }}><Text style={styles.error}>{error}</Text>{versionConflict ? <Pressable accessibilityRole="button" onPress={refreshAfterVersionConflict} style={{ alignSelf: 'flex-start', backgroundColor: colors.infoSoft, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 }}><Text style={{ color: colors.info, fontSize: 13, fontWeight: '800' }}>Оновити версію</Text></Pressable> : null}</View> : null}<View style={styles.actions}><Pressable accessibilityRole="button" disabled={saving} onPress={requestCancel} style={[styles.cancel, saving && styles.disabled]}><Text style={styles.cancelText}>Скасувати</Text></Pressable><Pressable accessibilityRole="button" disabled={saving || versionConflict} onPress={() => void save()} style={[styles.save, (saving || versionConflict) && styles.disabled]}>{saving ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.saveText}>{creating ? 'Створити замовлення' : 'Зберегти зміни'}</Text>}</Pressable></View>
      </> : null}
    </ScrollView>
    <DispatcherCalendar
      month={calendarMonth}
      onClose={() => setCalendarVisible(false)}
      onMonthChange={setCalendarMonth}
      onSelect={(date) => { update('scheduledDate', formatDispatcherDate(date)); setCalendarVisible(false); }}
      selectedDate={form ? parseDispatcherDate(form.scheduledDate) : null}
      visible={calendarVisible}
    />
    <DispatcherTimePicker
      onClose={() => setTimePickerVisible(false)}
      onConfirm={() => { update('scheduledTime', formatDispatcherTime(draftTime.hour, draftTime.minute)); setTimePickerVisible(false); }}
      onTimeChange={setDraftTime}
      time={draftTime}
      visible={timePickerVisible}
    />
    <ConfirmModal
      closingAnimationSpeed="fast"
      cancelLabel={confirmation === 'save' ? (creating ? 'Продовжити заповнення' : 'Продовжити редагування') : 'Залишитися'}
      confirmLabel={confirmation === 'save' ? (creating ? 'Створити замовлення' : 'Зберегти зміни') : confirmation === 'cancel' ? 'Скасувати зміни' : 'Вийти'}
      description={confirmation === 'save' ? (creating ? 'Замовлення буде передано логісту для подальшої обробки.' : criticalChanged ? 'Логіст та призначені виконавці отримають повідомлення про зміну умов.' : 'Зміни буде збережено в замовленні.') : confirmation === 'cancel' ? 'Усі внесені зміни буде втрачено.' : 'Внесені зміни буде втрачено.'}
      destructive={confirmation !== 'save'}
      onCancel={() => setConfirmation(null)}
      onConfirm={confirmAction}
      onClosed={handleConfirmationClosed}
      title={confirmation === 'save' ? (creating ? 'Створити замовлення?' : criticalChanged ? 'Умови замовлення зміняться' : 'Зберегти зміни?') : confirmation === 'cancel' ? 'Скасувати зміни?' : 'Вийти без збереження?'}
      visible={confirmation !== null}
    />
  </KeyboardAvoidingView></SafeAreaView>;
}

function State({ action, onAction, title }: { action?: string; onAction?(): void; title: string }) { return <View style={styles.state}><Text style={styles.stateText}>{title}</Text>{action ? <Pressable onPress={onAction} style={styles.retry}><Text style={styles.retryText}>{action}</Text></Pressable> : null}</View>; }
function Section({ children, title }: { children: React.ReactNode; title: string }) { return <View style={styles.card}><Text style={styles.section}>{title}</Text>{children}</View>; }
function DateField({ error, onPress, value }: { error?: string; onPress(): void; value: string }) { return <View style={[styles.field, styles.dateTimeField]}><Text style={styles.label}>Дата виконання<Text style={styles.required}> *</Text></Text><Pressable accessibilityLabel="Обрати дату виконання" accessibilityRole="button" onPress={onPress} style={[styles.dateInput, error && styles.inputError]}><Text style={styles.dateValue}>{value}</Text><SymbolView name={{ android: 'calendar_month', ios: 'calendar', web: 'calendar_month' }} size={20} tintColor={colors.primary} /></Pressable>{error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}</View>; }
function TimeField({ error, onPress, value }: { error?: string; onPress(): void; value: string }) { return <View style={[styles.field, styles.dateTimeField]}><Text style={styles.label}>Час подачі<Text style={styles.required}> *</Text></Text><Pressable accessibilityLabel="Обрати час подачі" accessibilityRole="button" onPress={onPress} style={[styles.dateInput, error && styles.inputError]}><Text style={styles.dateValue}>{value}</Text><SymbolView name={{ android: 'schedule', ios: 'clock', web: 'schedule' }} size={20} tintColor={colors.primary} /></Pressable>{error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}</View>; }
function OperationSelect({ error, loading, onChange, options, validationError, value }: { error: string | null; loading: boolean; onChange(value: OrderOperationType): void; options: OrderOperationTypeOption[]; validationError?: string; value: OrderOperationType | null }) { const [expanded, setExpanded] = useState(false); const [menuMounted, setMenuMounted] = useState(false); const [menuProgress] = useState(() => new Animated.Value(0)); const selectedName = options.find((option) => option.code === value)?.name ?? (value ? operationLabels[value] : null); const disabled = loading || options.length === 0; const closeMenu = () => { setExpanded(false); Animated.timing(menuProgress, { duration: 120, toValue: 0, useNativeDriver: true }).start(({ finished }) => { if (finished) setMenuMounted(false); }); }; useEffect(() => { if (expanded) { menuProgress.setValue(0); Animated.timing(menuProgress, { duration: 120, toValue: 1, useNativeDriver: true }).start(); } }, [expanded, menuProgress]); return <View style={[styles.field, menuMounted && styles.operationFieldOpen]}><Text style={styles.label}>Тип операції<Text style={styles.required}> *</Text></Text><Pressable accessibilityLabel="Обрати тип операції" accessibilityRole="button" disabled={disabled} onPress={() => { if (expanded) { closeMenu(); } else { setMenuMounted(true); setExpanded(true); } }} style={[styles.dateInput, disabled && styles.disabled, validationError && styles.inputError]}><Text style={[styles.dateValue, !value && styles.placeholder]}>{loading ? 'Завантаження…' : selectedName ?? 'Оберіть тип операції'}</Text><SymbolView name={expanded ? { android: 'keyboard_arrow_up', ios: 'chevron.up', web: 'keyboard_arrow_up' } : { android: 'keyboard_arrow_down', ios: 'chevron.down', web: 'keyboard_arrow_down' }} size={20} tintColor={colors.primary} /></Pressable>{validationError ? <Text accessibilityRole="alert" style={styles.error}>{validationError}</Text> : null}{error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}{menuMounted ? <Animated.View style={[styles.operationMenu, { opacity: menuProgress, transform: [{ translateY: menuProgress.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }) }] }]}>{options.map((option) => <Pressable key={option.code} onPress={() => { onChange(option.code); closeMenu(); }} style={[styles.operationOption, option.code === value && styles.operationOptionSelected]}><Text style={[styles.operationOptionText, option.code === value && styles.operationOptionTextSelected]}>{option.name}</Text></Pressable>)}</Animated.View> : null}</View>; }
function Field({ autoCapitalize, autoCorrect, error, keyboardType, label, maxLength, multiline, onChangeText, placeholder, required = true, spellCheck, textContentType, value }: { autoCapitalize?: 'words'; autoCorrect?: boolean; error?: string; keyboardType?: 'decimal-pad' | 'phone-pad'; label: string; maxLength?: number; multiline?: boolean; onChangeText(value: string): void; placeholder?: string; required?: boolean; spellCheck?: boolean; textContentType?: 'fullStreetAddress'; value: string }) { return <View style={styles.field}><Text style={styles.label}>{label}{required ? <Text style={styles.required}> *</Text> : null}</Text><TextInput autoCapitalize={autoCapitalize} autoCorrect={autoCorrect} maxLength={maxLength} multiline={multiline} keyboardType={keyboardType} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={colors.textMuted} spellCheck={spellCheck} style={[styles.input, multiline && styles.textarea, error && styles.inputError]} textContentType={textContentType} value={value} />{error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}</View>; }
function Choices<Value extends string>({ label, labels, onChange, options, value }: { label: string; labels: Record<Value, string>; onChange(value: Value): void; options: readonly Value[]; value: Value }) {
  const selectedIndex = Math.max(options.indexOf(value), 0);
  const [tabBarWidth, setTabBarWidth] = useState(0);
  const progress = useSharedValue(selectedIndex);
  const selectionColor = useSharedValue(getChoicePalette(String(value)).background);
  const tabs = useMemo(() => options.map((option) => {
    const palette = getChoicePalette(String(option));
    return {
      activeColor: palette.foreground,
      accessibilityLabel: `Обрати ${labels[option]}`,
      fallback: '•',
      icon: getChoiceIcon(String(option)),
      key: option,
      label: labels[option],
    } satisfies MobileWorkspaceTab;
  }), [labels, options]);

  useEffect(() => {
    progress.value = withTiming(selectedIndex, { duration: 180 });
    selectionColor.value = withTiming(getChoicePalette(String(value)).background, { duration: 180 });
  }, [progress, selectedIndex, selectionColor, value]);

  return <View style={styles.field}><Text style={styles.label}>{label}<Text style={styles.required}> *</Text></Text><MobileWorkspaceTabBar activeIndex={selectedIndex} compact flat onChange={(index) => onChange(options[index])} onLayoutWidthChange={setTabBarWidth} progress={progress} selectionColor={selectionColor} tabs={tabs} tight width={tabBarWidth} /></View>;
}
function getChoicePalette(option: string) { if (option === 'urgent') return dispatcherBadgeColors.danger; if (option === 'planned') return dispatcherBadgeColors.info; if (option === 'vip') return dispatcherBadgeColors.vip; return dispatcherBadgeColors.standard; }
function getChoiceIcon(option: string) { if (option === 'urgent') return { android: 'schedule', ios: 'clock', web: 'schedule' } as const; if (option === 'planned') return { android: 'calendar_month', ios: 'calendar', web: 'calendar_month' } as const; if (option === 'vip') return { android: 'workspace_premium', ios: 'crown', web: 'workspace_premium' } as const; return { android: 'person', ios: 'person', web: 'person' } as const; }
function DispatcherCalendar({ month, onClose, onMonthChange, onSelect, selectedDate, visible }: { month: Date; onClose(): void; onMonthChange(value: Date): void; onSelect(value: Date): void; selectedDate: Date | null; visible: boolean }) { const [mounted, setMounted] = useState(visible); const [progress] = useState(() => new Animated.Value(0)); useEffect(() => { if (visible) { const animationFrame = requestAnimationFrame(() => setMounted(true)); progress.setValue(0); Animated.timing(progress, { duration: 140, toValue: 1, useNativeDriver: true }).start(); return () => cancelAnimationFrame(animationFrame); } if (mounted) Animated.timing(progress, { duration: 220, toValue: 0, useNativeDriver: true }).start(({ finished }) => { if (finished) setMounted(false); }); }, [mounted, progress, visible]); const firstWeekday = (new Date(month.getFullYear(), month.getMonth(), 1).getDay() + 6) % 7; const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate(); const cells = Array.from({ length: firstWeekday + days }, (_, index) => index < firstWeekday ? null : index - firstWeekday + 1); const label = month.toLocaleDateString('uk-UA', { month: 'long', year: 'numeric' }); return <Modal animationType="none" onRequestClose={onClose} transparent visible={mounted}><Animated.View style={[styles.calendarBackdrop, { opacity: progress }]}><Pressable accessibilityLabel="Закрити календар" onPress={onClose} style={styles.modalTapArea}><Animated.View style={[styles.calendarSheet, { opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }]}><Pressable onPress={(event) => event.stopPropagation()}><View style={styles.calendarHeader}><Pressable accessibilityLabel="Попередній місяць" onPress={() => onMonthChange(new Date(month.getFullYear(), month.getMonth() - 1, 1))} style={styles.monthButton}><Text style={styles.monthArrow}>‹</Text></Pressable><Text style={styles.monthLabel}>{label}</Text><Pressable accessibilityLabel="Наступний місяць" onPress={() => onMonthChange(new Date(month.getFullYear(), month.getMonth() + 1, 1))} style={styles.monthButton}><Text style={styles.monthArrow}>›</Text></Pressable></View><View style={styles.weekdays}>{['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'].map((day) => <Text key={day} style={styles.weekday}>{day}</Text>)}</View><View style={styles.days}>{cells.map((day, index) => { if (!day) return <View key={`empty-${index}`} style={styles.day} />; const current = new Date(month.getFullYear(), month.getMonth(), day); const selected = selectedDate?.toDateString() === current.toDateString(); return <Pressable key={day} accessibilityLabel={`Обрати ${day}`} onPress={() => onSelect(current)} style={[styles.day, selected && styles.daySelected]}><Text style={[styles.dayText, selected && styles.dayTextSelected]}>{day}</Text></Pressable>; })}</View><Pressable onPress={onClose} style={styles.calendarClose}><Text style={styles.calendarCloseText}>Скасувати</Text></Pressable></Pressable></Animated.View></Pressable></Animated.View></Modal>; }
export function DispatcherTimePicker({ hourValues, minuteValues, onClose, onConfirm, onTimeChange, time, title = 'Час подачі', visible }: { hourValues?: readonly number[]; minuteValues?: readonly number[]; onClose(): void; onConfirm(): void; onTimeChange(value: { hour: number; minute: number }): void; time: { hour: number; minute: number }; title?: string; visible: boolean }) {
  const [mounted, setMounted] = useState(visible);
  const [progress] = useState(() => new Animated.Value(0));
  const hours = hourValues ?? Array.from({ length: 24 }, (_, value) => value);
  const minutes = minuteValues ?? Array.from({ length: 12 }, (_, value) => value * 5);

  useEffect(() => {
    progress.stopAnimation();

    if (visible) {
      let animationFrame: number | null = null;
      const mountFrame = requestAnimationFrame(() => {
        progress.setValue(0);
        setMounted(true);
        animationFrame = requestAnimationFrame(() => {
          Animated.timing(progress, {
            duration: 140,
            toValue: 1,
            useNativeDriver: true,
          }).start();
        });
      });
      return () => {
        cancelAnimationFrame(mountFrame);
        if (animationFrame !== null) cancelAnimationFrame(animationFrame);
        progress.stopAnimation();
      };
    }

    Animated.timing(progress, {
      duration: 120,
      toValue: 0,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) setMounted(false);
    });

    return () => progress.stopAnimation();
  }, [progress, visible]);

  return <Modal animationType="none" onRequestClose={onClose} transparent visible={mounted}>
    <Animated.View style={[styles.calendarBackdrop, { opacity: progress }]}>
      <Pressable accessibilityLabel="Закрити вибір часу" onPress={onClose} style={styles.modalTapArea}>
        <Animated.View style={[timePickerStyles.sheet, { opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }]}>
          <Pressable onPress={(event) => event.stopPropagation()}>
            <Text style={styles.timeTitle}>{title}</Text>
            <View style={timePickerStyles.wheels}>
              <TimeWheel accessibilityLabel="Обрати годину" onChange={(hour) => onTimeChange({ ...time, hour })} selected={time.hour} values={hours} />
              <Text style={timePickerStyles.separator}>:</Text>
              <TimeWheel accessibilityLabel="Обрати хвилини" onChange={(minute) => onTimeChange({ ...time, minute })} selected={time.minute} values={minutes} />
            </View>
            <View style={styles.timeActions}>
              <Pressable onPress={onClose} style={styles.timeCancel}><Text style={styles.calendarCloseText}>Скасувати</Text></Pressable>
              <Pressable onPress={onConfirm} style={styles.timeConfirm}><Text style={styles.timeConfirmText}>Готово</Text></Pressable>
            </View>
          </Pressable>
        </Animated.View>
      </Pressable>
    </Animated.View>
  </Modal>;
}

function TimeWheel({ accessibilityLabel, onChange, selected, values }: { accessibilityLabel: string; onChange(value: number): void; selected: number; values: readonly number[] }) {
  const scrollRef = useRef<ScrollView>(null);
  const selectedIndex = Math.max(values.indexOf(selected), 0);
  const [scrollPosition] = useState(() => new Animated.Value(selectedIndex * 44));
  const selectNearest = (offset: number) => {
    const index = Math.max(0, Math.min(values.length - 1, Math.round(offset / 44)));
    onChange(values[index]);
  };

  useEffect(() => {
    const frame = requestAnimationFrame(() => scrollRef.current?.scrollTo({ animated: false, y: selectedIndex * 44 }));
    return () => cancelAnimationFrame(frame);
  }, [selectedIndex]);

  return <View style={timePickerStyles.wheelColumn}>
    <View style={timePickerStyles.wheel}>
      <View pointerEvents="none" style={timePickerStyles.wheelSelection} />
      <WheelGuide side="left" />
      <WheelGuide side="right" />
      <Animated.ScrollView
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="adjustable"
        bounces={false}
        contentContainerStyle={timePickerStyles.wheelContent}
        decelerationRate={0.985}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollPosition } } }],
          { useNativeDriver: true },
        )}
        scrollEventThrottle={16}
        onMomentumScrollEnd={(event) => {
          selectNearest(event.nativeEvent.contentOffset.y);
        }}
        onScrollEndDrag={(event) => {
          if (Math.abs(event.nativeEvent.velocity?.y ?? 0) < 0.05) {
            selectNearest(event.nativeEvent.contentOffset.y);
          }
        }}
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        snapToAlignment="start"
        snapToInterval={44}
      >
        {values.map((value, index) => {
          const itemOffset = index * 44;
          const inputRange = [
            itemOffset - 132,
            itemOffset - 88,
            itemOffset - 44,
            itemOffset,
            itemOffset + 44,
            itemOffset + 88,
            itemOffset + 132,
          ];
          const opacity = scrollPosition.interpolate({
            extrapolate: 'clamp',
            inputRange,
            outputRange: [0.08, 0.2, 0.48, 1, 0.48, 0.2, 0.08],
          });
          const scale = scrollPosition.interpolate({
            extrapolate: 'clamp',
            inputRange,
            outputRange: [0.74, 0.8, 0.88, 1.12, 0.88, 0.8, 0.74],
          });

          return <Pressable
            key={value}
            onPress={() => scrollRef.current?.scrollTo({ animated: true, y: itemOffset })}
            style={timePickerStyles.wheelItem}
          >
            <Animated.Text style={[timePickerStyles.wheelText, { opacity, transform: [{ scale }] }]}>
              {String(value).padStart(2, '0')}
            </Animated.Text>
          </Pressable>;
        })}
      </Animated.ScrollView>
    </View>
  </View>;
}

function WheelGuide({ side }: { side: 'left' | 'right' }) {
  return <View pointerEvents="none" style={[timePickerStyles.wheelGuide, side === 'left' ? timePickerStyles.wheelGuideLeft : timePickerStyles.wheelGuideRight]}>
    <View style={[timePickerStyles.wheelGuideSegment, timePickerStyles.wheelGuideOuter]} />
    <View style={[timePickerStyles.wheelGuideSegment, timePickerStyles.wheelGuideNear]} />
    <View style={[timePickerStyles.wheelGuideSegment, timePickerStyles.wheelGuideCenter]} />
    <View style={[timePickerStyles.wheelGuideSegment, timePickerStyles.wheelGuideNear]} />
    <View style={[timePickerStyles.wheelGuideSegment, timePickerStyles.wheelGuideOuter]} />
  </View>;
}

const timePickerStyles = StyleSheet.create({
  separator: {
    color: colors.primary,
    fontSize: 28,
    fontWeight: '800',
    marginHorizontal: 8,
  },
  sheet: {
    backgroundColor: colors.surface,
    borderRadius: 20,
    maxWidth: 360,
    padding: 18,
    width: '100%',
    ...shadows.floating,
  },
  wheel: {
    height: 220,
    overflow: 'hidden',
    position: 'relative',
  },
  wheelColumn: {
    flex: 1,
    maxWidth: 128,
  },
  wheelContent: {
    paddingVertical: 88,
  },
  wheelGuide: {
    bottom: 0,
    position: 'absolute',
    top: 0,
    width: 1,
  },
  wheelGuideCenter: {
    flex: 3,
    opacity: 0.52,
  },
  wheelGuideLeft: {
    left: 0,
  },
  wheelGuideNear: {
    flex: 2,
    opacity: 0.24,
  },
  wheelGuideOuter: {
    flex: 1,
    opacity: 0.05,
  },
  wheelGuideRight: {
    right: 0,
  },
  wheelGuideSegment: {
    backgroundColor: colors.borderSubtle,
    flex: 1,
    width: 1,
  },
  wheelItem: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
  },
  wheelSelection: {
    backgroundColor: colors.canvas,
    height: 44,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 88,
  },
  wheels: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: 12,
  },
  wheelText: {
    color: colors.primary,
    fontSize: 22,
    fontWeight: '700',
  },
});

const styles = StyleSheet.create({ safe: { flex: 1, backgroundColor: colors.canvas }, content: { gap: 10, padding: 16 }, header: { alignItems: 'center', flexDirection: 'row', minHeight: 50, position: 'relative' }, back: { alignItems: 'center', backgroundColor: colors.surface, borderRadius: 13, height: 44, justifyContent: 'center', width: 44, zIndex: 1, ...shadows.card }, backText: { color: colors.primary, fontSize: 34, lineHeight: 36, marginTop: -4 }, title: { color: colors.primary, fontSize: 17, fontWeight: '800', left: 0, position: 'absolute', right: 0, textAlign: 'center' }, number: { color: colors.text, fontSize: 25, fontWeight: '800', marginTop: 2 }, createHint: { color: colors.textSecondary, fontSize: 14, lineHeight: 20, marginTop: 2 }, notice: { backgroundColor: colors.primarySoft, borderRadius: 12, color: colors.textSecondary, fontSize: 13, lineHeight: 18, padding: 12 }, card: { backgroundColor: colors.surface, borderRadius: 15, padding: 14, ...shadows.card }, section: { color: colors.text, fontSize: 16, fontWeight: '800', marginBottom: 5 }, dateTimeRow: { flexDirection: 'row', gap: 10 }, field: { marginTop: 11 }, dateTimeField: { flex: 1, marginTop: 0 }, operationFieldOpen: { elevation: 10, position: 'relative', zIndex: 10 }, label: { color: colors.textMuted, fontSize: 13, fontWeight: '600', marginBottom: 6 }, required: { color: colors.danger }, input: { borderColor: colors.borderSubtle, borderRadius: 10, borderWidth: 1, color: colors.text, fontSize: 15, minHeight: 44, paddingHorizontal: 12 }, inputError: { borderColor: colors.dangerBorder, backgroundColor: colors.dangerSurface }, dateInput: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderRadius: 10, borderWidth: 1, flexDirection: 'row', justifyContent: 'space-between', minHeight: 44, paddingHorizontal: 12 }, dateValue: { color: colors.text, fontSize: 15 }, placeholder: { color: colors.textMuted }, calendarIcon: { color: colors.primary, fontSize: 18 }, operationMenu: { backgroundColor: colors.surface, borderColor: colors.borderSubtle, borderRadius: 10, borderWidth: 1, left: 0, overflow: 'hidden', position: 'absolute', right: 0, top: 67, ...shadows.floating }, operationOption: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 }, operationOptionSelected: { backgroundColor: colors.primarySoft }, operationOptionText: { color: colors.textSecondary, fontSize: 14, fontWeight: '600' }, operationOptionTextSelected: { color: colors.primary, fontWeight: '800' }, textarea: { minHeight: 82, paddingTop: 11, textAlignVertical: 'top' }, segmentedChoices: { borderColor: colors.borderSubtle, borderRadius: 11, borderWidth: 1, flexDirection: 'row', overflow: 'hidden' }, segmentedChoice: { alignItems: 'center', flex: 1, flexDirection: 'row', gap: 7, justifyContent: 'center', minHeight: 56, paddingHorizontal: 9 }, segmentedChoiceFirst: { borderRightColor: colors.borderSubtle, borderRightWidth: 1 }, segmentedChoiceLast: {}, choiceIconFallback: { color: colors.textSecondary, fontSize: 18, fontWeight: '700' }, choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 }, choice: { backgroundColor: colors.canvas, borderRadius: 9, paddingHorizontal: 11, paddingVertical: 8 }, selected: { backgroundColor: colors.primarySoft }, choiceText: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' }, selectedText: { color: colors.primary }, error: { color: colors.danger, fontSize: 13, fontWeight: '600', lineHeight: 18 }, actions: { flexDirection: 'row', gap: 10 }, cancel: { alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.borderInteractive, borderRadius: 13, borderWidth: 1, flex: 0.8, justifyContent: 'center', minHeight: 50 }, cancelText: { color: colors.primary, fontSize: 15, fontWeight: '800' }, save: { alignItems: 'center', backgroundColor: colors.primary, borderRadius: 13, flex: 1.2, justifyContent: 'center', minHeight: 50 }, disabled: { opacity: 0.65 }, saveText: { color: colors.onPrimary, fontSize: 15, fontWeight: '800' }, state: { alignItems: 'center', backgroundColor: colors.surface, borderRadius: 15, gap: 12, marginTop: 28, padding: 24, ...shadows.card }, stateText: { color: colors.text, fontSize: 15, fontWeight: '700', textAlign: 'center' }, retry: { backgroundColor: colors.primary, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 }, retryText: { color: colors.onPrimary, fontSize: 13, fontWeight: '700' }, calendarBackdrop: { backgroundColor: colors.backdrop, flex: 1 }, modalTapArea: { alignItems: 'center', flex: 1, justifyContent: 'center', padding: 20 }, calendarSheet: { backgroundColor: colors.surface, borderRadius: 20, padding: 16, width: '100%', ...shadows.floating }, calendarHeader: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' }, monthButton: { alignItems: 'center', height: 38, justifyContent: 'center', width: 38 }, monthArrow: { color: colors.primary, fontSize: 30, lineHeight: 34 }, monthLabel: { color: colors.text, fontSize: 16, fontWeight: '800', textTransform: 'capitalize' }, weekdays: { flexDirection: 'row', marginTop: 12 }, weekday: { color: colors.textMuted, flex: 1, fontSize: 11, fontWeight: '700' }, days: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 }, day: { alignItems: 'center', height: 40, justifyContent: 'center', width: '14.2857%' }, daySelected: { backgroundColor: colors.primary, borderRadius: 20 }, dayText: { color: colors.text, fontSize: 14, fontWeight: '600' }, dayTextSelected: { color: colors.onPrimary, fontWeight: '800' }, calendarClose: { alignItems: 'center', marginTop: 12, minHeight: 42, justifyContent: 'center' }, calendarCloseText: { color: colors.primary, fontSize: 14, fontWeight: '800' }, timeTitle: { color: colors.text, fontSize: 17, fontWeight: '800', textAlign: 'center' }, timePreview: { color: colors.primary, fontSize: 28, fontWeight: '800', marginTop: 5, textAlign: 'center' }, timeLabel: { color: colors.textMuted, fontSize: 13, fontWeight: '700', marginTop: 16, marginBottom: 7 }, timeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 }, timeCell: { alignItems: 'center', backgroundColor: colors.canvas, borderRadius: 10, height: 38, justifyContent: 'center', width: '15.7%' }, timeActions: { flexDirection: 'row', gap: 10, marginTop: 18 }, timeCancel: { alignItems: 'center', borderColor: colors.borderInteractive, borderRadius: 11, borderWidth: 1, flex: 1, justifyContent: 'center', minHeight: 44 }, timeConfirm: { alignItems: 'center', backgroundColor: colors.primary, borderRadius: 11, flex: 1, justifyContent: 'center', minHeight: 44 }, timeConfirmText: { color: colors.onPrimary, fontSize: 14, fontWeight: '800' } });
