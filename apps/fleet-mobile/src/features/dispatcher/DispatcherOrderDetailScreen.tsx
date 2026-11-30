import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { SymbolView, type SymbolViewProps } from "expo-symbols";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

import { colors, shadows } from "@/constants/theme";
import { ActionButton } from "@/components/ActionButton";
import {
  getLogistOrderReturnTarget,
  getWorkspaceRootHref,
} from "@/features/workspaceBackNavigation";
import { ConfirmModal } from "@/features/driver/components/ConfirmModal";
import { buildLogistAssignedBoardContext } from "@/features/logist/logistAssignedBoardContextModel";
import {
  getAttentionAccessibilityText,
  getAttentionPresentation,
  getAttentionChangedFieldsText,
  getSynchronizedActiveAttentionReasons,
} from "@/features/logist/logistAttentionModel";
import { isUrgentResponseOrder } from "@/features/logist/logistUrgentResponseModel";
import {
  getLogistAssignmentAction,
  logistAssignmentActionCopy,
} from "@/features/logist/logistAssignmentActionModel";
import {
  createDefaultLogistAssignmentDraft,
  saveLogistAssignmentDraft,
} from "@/features/logist/logistAssignmentConditionsModel";
import type { OrderDetail } from "@/services/orders/ordersModel";
import { useOrders } from "@/state/OrdersProvider";

import {
  classLabels,
  dispatcherBadgeColors,
  formatDate,
  formatDateTime,
  formatExecutionInterval,
  formatMoney,
  formatPhone,
  getDispatcherStatusLabel,
  getDispatcherStatusTone,
  operationLabels,
  priorityLabels,
  type DispatcherBadgeTone,
} from "./orderPresentation";

type LoadState = {
  status: "loading" | "refreshing" | "success" | "error" | "not_found";
  order: OrderDetail | null;
  error: Error | null;
};

type OrderDetailMode = "admin" | "dispatcher" | "logist";
type AttentionPresentation = ReturnType<typeof getAttentionPresentation>;
type UrgentDriverRejectionPresentation = NonNullable<AttentionPresentation["urgentDriverRejection"]>;
type ResourceUnavailablePresentation = NonNullable<AttentionPresentation["resourceUnavailable"]>;

export function DispatcherOrderDetailScreen() {
  return <OrderDetailScreen mode="dispatcher" />;
}

export function AdminOrderDetailScreen() {
  return <OrderDetailScreen mode="admin" />;
}

export function LogistOrderDetailScreen() {
  return <OrderDetailScreen mode="logist" />;
}

function OrderDetailScreen({ mode }: { mode: OrderDetailMode }) {
  const {
    detailsById,
    canCancelOrder,
    cancelOrder,
    confirmAssignmentReview,
    getOrder,
  } = useOrders();
  const { orderId, returnTo } = useLocalSearchParams<{
    orderId?: string | string[];
    returnTo?: string | string[];
  }>();
  const id = Array.isArray(orderId) ? orderId[0] : orderId;
  const logistReturnTarget = mode === "logist"
    ? getLogistOrderReturnTarget(returnTo)
    : null;
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<LoadState>({
    status: "loading",
    order: null,
    error: null,
  });
  useEffect(() => {
    const latest = id ? detailsById[id] : null;
    if (latest) setState((current) => current.order === latest ? current : { status: 'success', order: latest, error: null });
  }, [id, detailsById]);
  const load = useCallback(
    async (refresh = false) => {
      if (!id) {
        setState({ status: "not_found", order: null, error: null });
        return;
      }
      setState((current) => ({
        ...current,
        status: refresh ? "refreshing" : "loading",
        error: null,
      }));
      try {
        const order = await getOrder(id);
        setState({ status: "success", order, error: null });
      } catch (error) {
        if (
          (error as { code?: string; kind?: string })?.code === "ORDER_NOT_FOUND" ||
          (error as { kind?: string })?.kind === "not_found"
        )
          setState({ status: "not_found", order: null, error: null });
        else
          setState((current) => ({
            status: "error",
            order: current.order,
            error: error instanceof Error ? error : new Error("Unknown error"),
          }));
      }
    },
    [getOrder, id],
  );
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const goBack = useCallback(() => {
    if (mode === "logist" && logistReturnTarget) {
      router.dismissTo(getWorkspaceRootHref("logist", logistReturnTarget));
      return;
    }
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace(getWorkspaceRootHref(mode));
  }, [logistReturnTarget, mode]);
  const showHistory = useCallback(
    () => {
      if (!id) {
        return;
      }
      if (mode === "admin") {
        router.push(`/(app)/admin/orders/${id}/history`);
        return;
      }
      if (mode === "logist") {
        router.push(`/(app)/logist/orders/${id}/history`);
        return;
      }
      router.push(`/(app)/dispatcher/orders/${id}/history`);
    },
    [id, mode],
  );
  const confirmReview = useCallback(async () => {
    if (!id || mode !== "logist" || !state.order) return;
    await confirmAssignmentReview(id, {
      expectedVersion: state.order.version ?? 1,
      idempotencyKey: `confirm-assignment-review-${id}-${state.order.version ?? 1}`,
    });
    await load(true);
  }, [confirmAssignmentReview, id, load, mode, state.order]);
  const cancelCurrentOrder = useCallback(async () => {
    if (!id || mode !== "logist" || !state.order) return;
    await cancelOrder(id, {
      expectedVersion: state.order.version ?? 1,
      idempotencyKey: `cancel-order-${id}-${state.order.version ?? 1}`,
    });
  }, [cancelOrder, id, mode, state.order]);

  return (
    <SafeAreaView edges={["top"]} style={styles.safeArea}>
      <View style={styles.screen}>
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: 28 + insets.bottom },
          ]}
          refreshControl={
            <RefreshControl
              onRefresh={() => void load(true)}
              refreshing={state.status === "refreshing"}
              tintColor={colors.primary}
            />
          }
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <Pressable
              accessibilityLabel="Назад"
              accessibilityRole="button"
              onPress={goBack}
              style={styles.headerAction}
            >
              <Text style={styles.backText}>‹</Text>
            </Pressable>
            <Text pointerEvents="none" style={styles.headerTitle}>
              Замовлення
            </Text>
            <View style={styles.headerActions}>
              <Pressable
                accessibilityLabel="Відкрити історію змін"
                accessibilityRole="button"
                onPress={showHistory}
                style={styles.smallAction}
              >
                <SymbolView
                  name={{ android: "history", ios: "clock.arrow.circlepath", web: "history" }}
                  size={21}
                  tintColor={colors.primary}
                />
              </Pressable>
              {mode === "dispatcher" ? (
              <Pressable
                accessibilityLabel="Редагувати замовлення"
                accessibilityRole="button"
                onPress={() =>
                  router.push(`/(app)/dispatcher/orders/${id}/edit`)
                }
                style={styles.smallAction}
              >
                <SymbolView
                  name={{ android: "edit", ios: "pencil", web: "edit" }}
                  size={22}
                  tintColor={colors.primary}
                />
                {/* <Text numberOfLines={1} style={styles.actionLabel}>
                  Редагувати
                </Text> */}
              </Pressable>
              ) : null}
            </View>
          </View>
          {state.status === "loading" ? (
            <StateCard title="Завантажуємо замовлення…" loading />
          ) : state.status === "not_found" ? (
            <StateCard
              title="Замовлення не знайдено"
              text="Можливо, його було видалено або воно більше недоступне."
              action="Повернутися до замовлень"
              onAction={goBack}
            />
          ) : state.status === "error" ? (
            <StateCard
              title="Не вдалося завантажити замовлення"
              text="Спробуйте повторити запит."
              action="Спробувати ще раз"
              onAction={() => void load()}
            />
          ) : state.order ? (
            <OrderDetails
              financialView
              canCancelOrder={canCancelOrder}
              logistView={mode === "logist"}
              onCancelOrder={cancelCurrentOrder}
              onCancellationComplete={goBack}
              onConfirmAssignmentReview={confirmReview}
              order={state.order}
            />
          ) : null}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

function StateCard({
  action,
  loading,
  onAction,
  text,
  title,
}: {
  action?: string;
  loading?: boolean;
  onAction?(): void;
  text?: string;
  title: string;
}) {
  return (
    <View style={styles.stateCard}>
      {loading ? <ActivityIndicator color={colors.primary} /> : null}
      <Text style={styles.stateTitle}>{title}</Text>
      {text ? <Text style={styles.stateText}>{text}</Text> : null}
      {action ? (
        <Pressable
          accessibilityRole="button"
          onPress={onAction}
          style={styles.retryButton}
        >
          <Text style={styles.retryText}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function OrderDetails({
  canCancelOrder,
  financialView,
  logistView,
  onCancelOrder,
  onCancellationComplete,
  onConfirmAssignmentReview,
  order,
}: {
  canCancelOrder?: boolean;
  financialView?: boolean;
  logistView?: boolean;
  onCancelOrder?(): Promise<void>;
  onCancellationComplete?(): void;
  onConfirmAssignmentReview?(): Promise<void>;
  order: OrderDetail;
}) {
  const [modal, setModal] = useState<'cancel_order' | 'change' | 'review' | 'response' | null>(null);
  const [pendingModal, setPendingModal] = useState<'change' | 'dismiss' | null>(null);
  const cancelCompletedRef = useRef(false);
  const [cancelCloseSignal, setCancelCloseSignal] = useState(0);
  const [reviewCloseSignal, setReviewCloseSignal] = useState(0);
  const [actionError, setActionError] = useState<string | null>(null);
  const [submittingAction, setSubmittingAction] = useState(false);
  const needsReassignmentChoice = logistView && isUrgentResponseOrder(order);
  const assignmentAction = logistView ? getLogistAssignmentAction(order) : 'none';
  const assignmentCopy = logistAssignmentActionCopy[assignmentAction];
  const closeModal = useCallback(() => {
    setPendingModal(null);
    setActionError(null);
    setModal(null);
  }, []);
  const handleModalClosed = useCallback(() => {
    if (!pendingModal) return;
    const nextModal = pendingModal;
    setPendingModal(null);
    setModal(nextModal === 'change' ? nextModal : null);
  }, [pendingModal]);
  const handleReviewDismiss = useCallback(() => {
    if (pendingModal) {
      handleModalClosed();
      return;
    }
    closeModal();
  }, [closeModal, handleModalClosed, pendingModal]);
  const handleCancelOrderDismiss = useCallback(() => {
    const shouldReturn = cancelCompletedRef.current;
    cancelCompletedRef.current = false;
    closeModal();
    if (shouldReturn) {
      onCancellationComplete?.();
    }
  }, [closeModal, onCancellationComplete]);
  const openConditions = useCallback(() => {
    closeModal();
    router.push(`/(app)/logist/orders/${order.id}/conditions`);
  }, [closeModal, order.id]);
  const openVehicles = useCallback(() => {
    closeModal();
    const defaultDraft = createDefaultLogistAssignmentDraft();
    const plannedDuration = order.scheduledEndAt
      ? Math.round((Date.parse(order.scheduledEndAt) - Date.parse(order.scheduledAt)) / 60_000)
      : defaultDraft.durationMinutes;
    const durationMinutes = Number.isFinite(plannedDuration)
      ? Math.max(30, plannedDuration)
      : defaultDraft.durationMinutes;
    const payment = order.financialPlan?.plannedExecutorPaymentMinor
      ?? defaultDraft.executorPaymentMinor;
    saveLogistAssignmentDraft(order.id, {
      durationMinutes,
      executorPaymentMinor: payment,
      paymentText: String(payment / 100),
      selectedVehicleId: null,
    });
    router.push(`/(app)/logist/orders/${order.id}/vehicles`);
  }, [closeModal, order]);
  const startAssignment = useCallback(() => {
    if (needsReassignmentChoice) {
      setModal('response');
      return;
    }
    openConditions();
  }, [needsReassignmentChoice, openConditions]);
  const openChangeAssignment = useCallback(() => {
    setActionError(null);
    setPendingModal('change');
    setReviewCloseSignal((current) => current + 1);
  }, []);
  const closeReviewAfterSuccess = useCallback(() => {
    setPendingModal('dismiss');
    setReviewCloseSignal((current) => current + 1);
  }, []);
  const submitAction = useCallback(async (
    action: 'cancel_order' | 'confirm_review',
  ) => {
    const handler = action === 'cancel_order'
      ? onCancelOrder
      : onConfirmAssignmentReview;
    if (!handler) return;
    setActionError(null);
    setSubmittingAction(true);
    try {
      await handler();
      if (action === 'cancel_order') {
        cancelCompletedRef.current = true;
        setCancelCloseSignal((current) => current + 1);
      } else {
        closeReviewAfterSuccess();
      }
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Не вдалося виконати дію. Спробуйте ще раз.');
    } finally {
      setSubmittingAction(false);
    }
  }, [closeReviewAfterSuccess, onCancelOrder, onConfirmAssignmentReview]);
  const handleAssignmentAction = useCallback(() => {
    if (assignmentAction === 'start_assignment') {
      startAssignment();
      return;
    }
    if (assignmentAction === 'change_assignment') {
      setModal('change');
      return;
    }
    if (assignmentAction === 'confirm_assignment_review') {
      setModal('review');
      return;
    }
  }, [assignmentAction, startAssignment]);
  return (
    <>
      <View style={styles.hero}>
        <View style={styles.heroText}>
          <Text style={styles.orderNumber}>{order.orderNumber}</Text>
          <View style={styles.badges}>
            <Badge
              icon={
                order.priority === "urgent"
                  ? { android: "access_time", ios: "clock", web: "access_time" }
                  : { android: "event", ios: "calendar", web: "event" }
              }
              label={priorityLabels[order.priority]}
              tone={order.priority === "urgent" ? "danger" : "info"}
            />
            <Badge
              label={classLabels[order.serviceClass]}
              tone={order.serviceClass === "vip" ? "vip" : "standard"}
            />
            <Badge
              label={getDispatcherStatusLabel(order)}
              tone={getDispatcherStatusTone(order.status)}
            />
          </View>
          <Text style={styles.created}>
            Створено&nbsp; {formatDateTime(order.createdAt)}
            {order.dispatcherName
              ? `  ·  Диспетчер: ${order.dispatcherName}`
              : ""}
          </Text>
        </View>
      </View>
      <LogistAttentionNotice order={order} />
      <InfoCard title="Інформація про замовлення">
        <InfoRow
          icon="calendar"
          label="Дата виконання"
          value={formatDate(order.scheduledAt)}
        />
        <InfoRow
          icon="clock"
          label="Час виконання"
          accessibilityLabel={`Час виконання: ${formatExecutionInterval(order.scheduledAt, order.scheduledEndAt)}`}
          value={formatExecutionInterval(order.scheduledAt, order.scheduledEndAt)}
        />
        <InfoRow
          icon="tag"
          label="Тип операції"
          value={operationLabels[order.operationType]}
          last
        />
      </InfoCard>
      <InfoCard title="Маршрут">
        <RouteRow
          color={colors.successDot}
          label="Адреса подачі"
          value={order.pickupAddress}
        />
        <RouteRow
          color={colors.routeDestination}
          label="Адреса доставки"
          value={order.destinationAddress}
        />
      </InfoCard>
      <InfoCard title="Клієнт">
        <InfoRow
          icon="person"
          label="Ім’я замовника"
          value={order.customerName ?? "Не вказано"}
        />
        <InfoRow
          icon="phone"
          label="Телефон"
          value={formatPhone(order.customerPhone)}
          last
        />
      </InfoCard>
      <InfoCard title="Деталі замовлення">
        <InfoRow
          icon="scalemass"
          label="Вага покійного, кг"
          value={
            order.deceasedWeightKg == null
              ? "Не вказано"
              : `${order.deceasedWeightKg} кг`
          }
        />
        <InfoRow
          icon="banknote"
          label="Ціна для клієнта, грн"
          value={formatMoney(order.clientPriceMinor)}
        />
        {financialView && order.financialPlan ? (
          <>
            <InfoRow
              icon={{ android: "payments", ios: "banknote", web: "payments" }}
              label="Планова виплата виконавцю, грн"
              value={formatMoney(order.financialPlan.plannedExecutorPaymentMinor)}
            />
            <InfoRow
              icon={{ android: "account_balance", ios: "building.columns", web: "account_balance" }}
              label="Залишок компанії, грн"
              value={formatMoney(order.financialPlan.companyRemainderMinor)}
            />
          </>
        ) : null}
        <InfoRow
          icon="message"
          label="Коментар"
          value={order.dispatcherComment || "Не вказано"}
          last
        />
      </InfoCard>
      <LogistOperationalContext order={order} />
      {assignmentAction !== 'none' ? (
        <>
          <Pressable
            accessibilityHint={assignmentCopy.description}
            accessibilityLabel={assignmentCopy.label}
            accessibilityRole="button"
            onPress={handleAssignmentAction}
            style={styles.assignVehicleButton}
          >
            <SymbolView
              name={{ android: "playlist_add_check", ios: "list.clipboard", web: "assignment" }}
              size={20}
              tintColor={colors.onPrimary}
            />
            <Text style={styles.assignVehicleText}>{assignmentCopy.label}</Text>
          </Pressable>
        </>
      ) : null}
      {logistView
        && canCancelOrder
        && order.status !== 'completed'
        && order.status !== 'cancelled' ? (
          <ActionButton
            accessibilityLabel="Скасувати замовлення"
            onPress={() => {
              cancelCompletedRef.current = false;
              setActionError(null);
              setModal('cancel_order');
            }}
            variant="danger"
          >
            Скасувати замовлення
          </ActionButton>
        ) : null}
      {modal === 'response' ? (
        <ConfirmModal
          cancelLabel="До вибору борта"
          confirmLabel="До умов виконання"
          description="Попереднє призначення завершено. Замовлення потрібно закріпити за іншим бортом. Збережені тривалість і планова виплата залишилися в чернетці. Перевірте умови або одразу оберіть доступний борт."
          onCancel={openVehicles}
          onConfirm={openConditions}
          onClosed={handleModalClosed}
          onDismiss={closeModal}
          title="Як продовжити?"
          visible
        />
      ) : null}
      {modal === 'change' ? (
        <ConfirmModal
          cancelLabel="Обрати інший борт"
          confirmLabel="Перевірити умови"
          description="Борт уже закріплено, але рейс ще не розпочато. Можна уточнити умови виконання або перейти одразу до вибору іншого борта. Попередня спроба залишиться в історії."
          onCancel={openVehicles}
          onConfirm={openConditions}
          onClosed={handleModalClosed}
          onDismiss={closeModal}
          title="Змінити призначення?"
          visible
        />
      ) : null}
      {modal === 'review' ? (
        <ConfirmModal
          cancelLabel="Змінити призначення"
          confirmLabel="Залишити поточний борт"
          description="Диспетчер змінив критичні дані замовлення. Залиште поточний борт, якщо він усе ще підходить, або відкрийте вибір умов і нового борта."
          errorMessage={actionError}
          loading={submittingAction}
          onCancel={openChangeAssignment}
          onConfirm={() => void submitAction('confirm_review')}
          onDismiss={handleReviewDismiss}
          title="Перевірити призначення"
          closeSignal={reviewCloseSignal}
          visible
        />
      ) : null}
      {modal === 'cancel_order' ? (
        <ConfirmModal
          cancelLabel="Не скасовувати"
          confirmLabel="Скасувати замовлення"
          description={order.status === 'in_progress'
            ? "Водій уже виконує рейс. Замовлення буде скасовано, а рейс зникне з активних завдань водія."
            : "Замовлення буде скасовано. Якщо борт уже призначено, пов’язаний рейс зникне з активних завдань водія."}
          destructive
          closeSignal={cancelCloseSignal}
          errorMessage={actionError}
          loading={submittingAction}
          onCancel={closeModal}
          onConfirm={() => void submitAction('cancel_order')}
          onDismiss={handleCancelOrderDismiss}
          title="Скасувати замовлення?"
          visible
        />
      ) : null}
    </>
  );
}

function LogistOperationalContext({ order }: { order: OrderDetail }) {
  const assignedBoard = buildLogistAssignedBoardContext(order);
  const isCompleted = order.status === "completed";

  return (
    <>
      <InfoCard title={isCompleted ? "Виконання замовлення" : "Призначення та виконання"}>
        {assignedBoard ? (
          <>
            <LogistBoardRow
              label={isCompleted ? "Борт виконання" : "Призначений борт"}
              boardIdentity={assignedBoard.boardIdentity}
              boardName={assignedBoard.boardName}
            />
            <InfoRow
              icon={{ android: "person", ios: "person.crop.circle", web: "person" }}
              label={isCompleted ? "Виконавець" : "Поточний водій"}
              value={assignedBoard.driverName}
            />
            <InfoRow
              icon={{
                android: "route",
                ios: "point.topleft.down.curvedto.point.bottomright.up",
                web: "route",
              }}
              label="Етап виконання"
              value={assignedBoard.executionStage}
              last
            />
          </>
        ) : (
          <InfoRow
            icon={{ android: "directions_car", ios: "car", web: "directions_car" }}
            label="Призначений борт"
            last
            value="Борт не призначено"
          />
        )}
      </InfoCard>
    </>
  );
}

function LogistAttentionNotice({ order }: { order: OrderDetail }) {
  const reasons = getSynchronizedActiveAttentionReasons(order);

  if (reasons.length === 0) {
    return null;
  }

  const presentations = reasons.map((reason) => ({
    presentation: getAttentionPresentation(reason),
    reason,
  }));
  const previousAssignmentIndex = presentations.findIndex(
    ({ presentation }) => Boolean(
      presentation.urgentDriverRejection || presentation.resourceUnavailable,
    ),
  );
  const previousAssignmentItem = previousAssignmentIndex >= 0
    ? presentations[previousAssignmentIndex]
    : null;
  const orderedPresentations = previousAssignmentItem
    ? [
      previousAssignmentItem,
      ...presentations.filter((_, index) => index !== previousAssignmentIndex),
    ]
    : presentations;

  return (
    <View
      accessibilityLabel={`Потребує уваги. ${getAttentionAccessibilityText(reasons)}`}
      style={styles.attentionNotice}
    >
      <View style={styles.attentionNoticeContent}>
        {previousAssignmentItem ? null : (
          <View style={styles.attentionNoticeHeading}>
            <SymbolView
              name={{ android: "warning_amber", ios: "exclamationmark.triangle.fill", web: "warning" }}
              size={18}
              tintColor={colors.attentionAccent}
            />
            <Text style={styles.attentionNoticeTitle}>Потребує уваги</Text>
          </View>
        )}
        {orderedPresentations.map(({ presentation, reason }, index) => {
          const rejection = presentation.urgentDriverRejection;
          const resourceUnavailable = presentation.resourceUnavailable;
          if (rejection) {
            return (
              <DriverRejectionNoticeContent
                key={`${reason.code}-${reason.detectedAt}`}
                presentation={presentation}
                rejection={rejection}
                showTrailingDivider={index < orderedPresentations.length - 1}
              />
            );
          }
          if (resourceUnavailable) {
            return (
              <ResourceUnavailableNoticeContent
                key={`${reason.code}-${reason.detectedAt}`}
                presentation={presentation}
                resourceUnavailable={resourceUnavailable}
                showTrailingDivider={index < orderedPresentations.length - 1}
              />
            );
          }
          const changedFieldsText = getAttentionChangedFieldsText(reason);
          const rejectedVehicleLabel = presentation.rejectedVehicle
            ? [presentation.rejectedVehicle.boardNumber, presentation.rejectedVehicle.model]
              .filter(Boolean)
              .join(' · ') || presentation.rejectedVehicle.plateNumber
            : null;
          return (
            <View key={`${reason.code}-${reason.detectedAt}`} style={styles.attentionNoticeReasonBlock}>
              {rejectedVehicleLabel ? <Text style={styles.attentionNoticeDriver}>Борт: {rejectedVehicleLabel}</Text> : null}
              {presentation.driverName ? <Text style={styles.attentionNoticeDriver}>Відмовився: {presentation.driverName}</Text> : null}
              {changedFieldsText ? (
                <>
                  <Text style={styles.attentionNoticeReason}>{presentation.title}</Text>
                  <Text style={styles.attentionNoticeDescription}>{changedFieldsText}</Text>
                </>
              ) : (
                <>
                  <Text style={styles.attentionNoticeReason}>{presentation.title}</Text>
                  <Text style={styles.attentionNoticeDescription}>{presentation.description}</Text>
                </>
              )}
              {presentation.driverComment ? <Text style={styles.attentionNoticeComment}>Коментар водія: {presentation.driverComment}</Text> : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}

function DriverRejectionNoticeContent({
  presentation,
  rejection,
  showTrailingDivider,
}: {
  presentation: AttentionPresentation;
  rejection: UrgentDriverRejectionPresentation;
  showTrailingDivider: boolean;
}) {
  return (
    <View style={styles.attentionRejectionNoticeBlock}>
      <Text style={styles.attentionRejectionNoticeTitle}>{presentation.title}</Text>
      <Text style={styles.attentionRejectionNoticeDescription}>{presentation.description}</Text>
      <View style={styles.attentionRejectionNoticeDivider} />
      <Text style={styles.attentionRejectionNoticeSectionLabel}>Попереднє призначення</Text>
      <AttentionRejectionNoticeRow
        label="Борт"
        value={rejection.vehicle.name ?? "Не вказано"}
      />
      <AttentionRejectionNoticeRow
        label="Водій"
        value={rejection.driverName ?? "Не вказано"}
      />
      <View style={styles.attentionRejectionNoticeReasonRow}>
        <Text style={styles.attentionRejectionNoticeReasonText}>
          Причина відмови: <Text style={styles.attentionRejectionNoticeReasonValue}>{rejection.reason}</Text>
        </Text>
      </View>
      {showTrailingDivider ? <View style={styles.attentionRejectionNoticeDivider} /> : null}
    </View>
  );
}

function ResourceUnavailableNoticeContent({
  presentation,
  resourceUnavailable,
  showTrailingDivider,
}: {
  presentation: AttentionPresentation;
  resourceUnavailable: ResourceUnavailablePresentation;
  showTrailingDivider: boolean;
}) {
  return (
    <View style={styles.attentionRejectionNoticeBlock}>
      <Text style={styles.attentionRejectionNoticeTitle}>{presentation.title}</Text>
      <Text style={styles.attentionRejectionNoticeDescription}>{resourceUnavailable.description}</Text>
      <View style={styles.attentionRejectionNoticeDivider} />
      <Text style={styles.attentionRejectionNoticeSectionLabel}>
        {resourceUnavailable.breakdownReason
          ? 'Недоступний борт на момент поломки'
          : 'Недоступний борт'}
      </Text>
      <AttentionRejectionNoticeRow
        label="Борт"
        value={resourceUnavailable.vehicle.name ?? "Не вказано"}
      />
      {resourceUnavailable.driverName ? (
        <AttentionRejectionNoticeRow
          label="Водій зміни"
          value={resourceUnavailable.driverName}
        />
      ) : null}
      {resourceUnavailable.breakdownReason ? (
        <View style={styles.attentionRejectionNoticeReasonRow}>
          <Text style={styles.attentionRejectionNoticeReasonText}>
            Причина несправності:{" "}
            <Text style={styles.attentionRejectionNoticeReasonValue}>
              {resourceUnavailable.breakdownReason}
            </Text>
          </Text>
        </View>
      ) : null}
      {showTrailingDivider ? <View style={styles.attentionRejectionNoticeDivider} /> : null}
    </View>
  );
}

function AttentionRejectionNoticeRow({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <View style={styles.attentionRejectionNoticeRow}>
      <Text style={styles.attentionRejectionNoticeLabel}>{label}</Text>
      <Text numberOfLines={2} style={styles.attentionRejectionNoticeValue}>{value}</Text>
    </View>
  );
}

function InfoCard({
  children,
  title,
}: {
  children: React.ReactNode;
  title: string;
}) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{title}</Text>
      {children}
    </View>
  );
}
function InfoRow({
  icon,
  accessibilityLabel,
  label,
  last,
  value,
}: {
  icon: string | SymbolViewProps["name"];
  accessibilityLabel?: string;
  label: string;
  last?: boolean;
  value: string;
}) {
  return (
    <View accessibilityLabel={accessibilityLabel} style={[styles.infoRow, !last && styles.rowBorder]}>
      <SymbolView name={icon as never} size={17} tintColor={colors.textMuted} />
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}
function LogistBoardRow({
  label,
  boardIdentity,
  boardName,
}: {
  label: string;
  boardIdentity: string;
  boardName: string;
}) {
  return (
    <View style={[styles.infoRow, styles.rowBorder]}>
      <SymbolView
        name={{ android: "directions_car", ios: "car", web: "directions_car" }}
        size={17}
        tintColor={colors.textMuted}
      />
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.logistBoardValue}>
        <Text numberOfLines={1} style={styles.rowValue}>{boardName}</Text>
        <Text numberOfLines={1} style={styles.logistBoardIdentity}>{boardIdentity}</Text>
      </View>
    </View>
  );
}
function RouteRow({
  color,
  label,
  value,
}: {
  color: string;
  label: string;
  value: string;
}) {
  return (
    <View style={styles.routeRow}>
      <View style={[styles.routeDot, { backgroundColor: color }]} />
      <View style={styles.routeCopy}>
        <Text style={styles.routeLabel}>{label}</Text>
        <Text style={styles.routeValue}>{value}</Text>
      </View>
    </View>
  );
}
function Badge({
  icon,
  label,
  tone,
}: {
  icon?: SymbolViewProps["name"];
  label: string;
  tone: DispatcherBadgeTone;
}) {
  const badgeColors = dispatcherBadgeColors[tone];
  const backgroundColor =
    tone === "standard" ? colors.primarySoft : badgeColors.background;
  return (
    <View style={[styles.badge, { backgroundColor }]}>
      {icon ? (
        <SymbolView name={icon} size={14} tintColor={badgeColors.foreground} />
      ) : null}
      <Text style={[styles.badgeText, { color: badgeColors.foreground }]}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas },
  screen: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 8, gap: 10 },
  header: {
    minHeight: 52,
    position: "relative",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  headerTitle: {
    position: "absolute",
    left: 0,
    right: 0,
    color: colors.primary,
    fontSize: 17,
    fontWeight: "800",
    textAlign: "center",
  },
  headerAction: {
    zIndex: 1,
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  backText: {
    color: colors.primary,
    fontSize: 31,
    lineHeight: 34,
    marginTop: -2,
  },
  headerActions: { zIndex: 1, flexDirection: "row", gap: 7 },
  smallAction: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
    gap: 1,
    borderRadius: 13,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  actionLabel: {
    color: colors.primary,
    fontSize: 7,
    fontWeight: "700",
    letterSpacing: -0.2,
  },
  hero: {
    marginTop: -4,
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    paddingVertical: 5,
  },
  heroText: { flex: 1 },
  orderNumber: {
    color: colors.text,
    fontSize: 27,
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 9 },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  badgeText: { fontSize: 11, fontWeight: "800" },
  created: {
    marginTop: 10,
    color: colors.textMuted,
    fontSize: 11,
    lineHeight: 16,
  },
  card: {
    borderRadius: 15,
    backgroundColor: colors.surface,
    padding: 14,
    paddingBottom: 8,
    ...shadows.card,
  },
  cardTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "800",
    marginBottom: 7,
  },
  infoRow: {
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingVertical: 7,
  },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: colors.borderSubtle },
  rowLabel: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 20,
    flexShrink: 1,
  },
  rowValue: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: "700",
    textAlign: "right",
  },
  logistBoardValue: { flex: 1, alignItems: "flex-end" },
  logistBoardIdentity: {
    marginTop: 2,
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: "700",
    textAlign: "right",
  },
  attentionNotice: {
    flexDirection: "row",
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.attentionAccent,
    borderLeftWidth: 7,
    borderRadius: 15,
    backgroundColor: colors.attentionAccentSoft,
    ...shadows.card,
  },
  attentionNoticeContent: { flex: 1, paddingHorizontal: 14, paddingVertical: 13 },
  attentionNoticeHeading: { flexDirection: "row", alignItems: "center", gap: 7 },
  attentionNoticeTitle: { color: colors.attentionAccent, fontSize: 14, fontWeight: "800" },
  attentionNoticeReasonBlock: { marginTop: 8 },
  attentionNoticeDriver: { color: colors.text, fontSize: 12, fontWeight: "800", lineHeight: 17, marginBottom: 3 },
  attentionNoticeReason: { color: colors.text, fontSize: 14, fontWeight: "800", lineHeight: 19 },
  attentionNoticeDescription: { marginTop: 3, color: colors.textSecondary, fontSize: 12, fontWeight: "600", lineHeight: 17 },
  attentionNoticeComment: { marginTop: 4, color: colors.textSecondary, fontSize: 12, fontStyle: "italic", lineHeight: 17 },
  attentionRejectionNoticeBlock: { gap: 6 },
  attentionRejectionNoticeTitle: { color: colors.text, fontSize: 18, fontWeight: "800", lineHeight: 24 },
  attentionRejectionNoticeDescription: { color: colors.textSecondary, fontSize: 13, fontWeight: "600", lineHeight: 19 },
  attentionRejectionNoticeDivider: { backgroundColor: colors.attentionAccent, height: 1, opacity: 0.22 },
  attentionRejectionNoticeSectionLabel: { color: colors.attentionAccent, fontSize: 11, fontWeight: "800", lineHeight: 15, textTransform: "uppercase" },
  attentionRejectionNoticeRow: { alignItems: "center", flexDirection: "row", gap: 6, minHeight: 20 },
  attentionRejectionNoticeLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: "600", lineHeight: 17 },
  attentionRejectionNoticeValue: { color: colors.text, flex: 1, fontSize: 14, fontWeight: "800", lineHeight: 18 },
  attentionRejectionNoticeReasonRow: { alignItems: "flex-start", flexDirection: "row", gap: 12 },
  attentionRejectionNoticeReasonText: { color: colors.textSecondary, flex: 1, fontSize: 13, fontWeight: "600", lineHeight: 22, paddingTop: 1 },
  attentionRejectionNoticeReasonValue: { color: colors.attentionAccent, fontWeight: "800" },
  assignVehicleButton: { minHeight: 50, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 14, backgroundColor: colors.primary, paddingHorizontal: 16, ...shadows.card },
  assignVehicleText: { color: colors.onPrimary, fontSize: 14, fontWeight: "800" },
  routeRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    paddingVertical: 7,
  },
  routeDot: { width: 8, height: 8, borderRadius: 8, marginTop: 5 },
  routeCopy: { flex: 1 },
  routeLabel: { color: colors.textMuted, fontSize: 13 },
  routeValue: {
    marginTop: 1,
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: "700",
    lineHeight: 18,
  },
  stateCard: {
    alignItems: "center",
    gap: 10,
    marginTop: 20,
    borderRadius: 15,
    backgroundColor: colors.surface,
    padding: 24,
    ...shadows.card,
  },
  stateTitle: {
    color: colors.text,
    fontSize: 16,
    fontWeight: "800",
    textAlign: "center",
  },
  stateText: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
  },
  retryButton: {
    borderRadius: 10,
    backgroundColor: colors.primary,
    paddingHorizontal: 15,
    paddingVertical: 10,
  },
  retryText: { color: colors.onPrimary, fontSize: 12, fontWeight: "800" },
});
