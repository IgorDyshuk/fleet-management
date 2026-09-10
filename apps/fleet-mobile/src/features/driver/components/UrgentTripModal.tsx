import type {
  BreakdownReason,
  DriverTrip,
  UrgentRejectionReason,
} from '@project-fleet/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { colors } from '@/constants/theme';
import { breakdownReasonOptions } from '@/features/fleet/breakdownReasons';
import { urgentDriverRejectionOptions } from '@/services/orders/urgentRejectionPresentation';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  formatTime,
  getDispatcherCommentLabel,
  getUrgentDecisionSecondsLeft,
} from '../driverUtils';
import { DriverModal } from './DriverModal';
import { ConfirmModal } from './ConfirmModal';

// Only a defensive fallback for incomplete mock data. A real driver trip must
// always use `confirmationExpiresAt` supplied by the server.
const RESPONSE_TIME_MS = 10_000;

const rejectionOptions = urgentDriverRejectionOptions;

interface UrgentTripModalProps {
  trip: DriverTrip;
  loading: boolean;
  minimized?: boolean;
  visible?: boolean;
  onClosed?: () => void;
  onExpand?(): void;
  onMinimize?(): void;
  onAccept(): Promise<boolean>;
  onReject(reason: UrgentRejectionReason, comment?: string): Promise<boolean>;
  onReportVehicleProblem(reason: BreakdownReason, comment?: string): Promise<boolean>;
  onTimeout(): Promise<boolean>;
}

export function UrgentTripModal({
  trip,
  loading,
  minimized = false,
  visible = true,
  onClosed,
  onExpand,
  onMinimize,
  onAccept,
  onReject,
  onReportVehicleProblem,
  onTimeout,
}: UrgentTripModalProps) {
  const insets = useSafeAreaInsets();
  const getDeadlineAt = useCallback(
    () => trip.confirmationExpiresAt
      ? new Date(trip.confirmationExpiresAt).getTime()
      : Date.now() + RESPONSE_TIME_MS,
    [trip.confirmationExpiresAt],
  );
  const [secondsLeft, setSecondsLeft] = useState(() =>
    getUrgentDecisionSecondsLeft(getDeadlineAt()),
  );
  const [decisionPending, setDecisionPending] = useState(false);
  const [showRejection, setShowRejection] = useState(false);
  const [hasTriedToContinue, setHasTriedToContinue] = useState(false);
  const [showBreakdownPage, setShowBreakdownPage] = useState(false);
  const [hasTriedBreakdownContinue, setHasTriedBreakdownContinue] = useState(false);
  const [showBreakdownConfirmation, setShowBreakdownConfirmation] = useState(false);
  const [openBreakdownConfirmationAfterClose, setOpenBreakdownConfirmationAfterClose] = useState(false);
  const [returnToBreakdownPickerAfterClose, setReturnToBreakdownPickerAfterClose] = useState(false);
  const [selectedReason, setSelectedReason] = useState<Exclude<
    UrgentRejectionReason,
    'timeout'
  > | null>(null);
  const [comment, setComment] = useState('');
  const [breakdownReason, setBreakdownReason] = useState<BreakdownReason | null>(null);
  const [breakdownComment, setBreakdownComment] = useState('');
  const [isExpanding, setIsExpanding] = useState(false);
  const [isMinimizing, setIsMinimizing] = useState(false);
  const expansionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const minimizeFrame = useRef<number | null>(null);
  const timeoutSent = useRef(false);
  const decisionSent = useRef(false);

  useEffect(() => () => {
    if (expansionTimer.current) {
      clearTimeout(expansionTimer.current);
    }
    if (minimizeFrame.current !== null) {
      cancelAnimationFrame(minimizeFrame.current);
    }
  }, []);

  const handleExpand = useCallback(() => {
    if (expansionTimer.current) {
      clearTimeout(expansionTimer.current);
    }
    setIsExpanding(true);
    setIsMinimizing(false);
    onExpand?.();
    expansionTimer.current = setTimeout(() => {
      setIsExpanding(false);
      expansionTimer.current = null;
    }, 520);
  }, [onExpand]);

  const handleMinimize = useCallback(() => {
    if (expansionTimer.current) {
      clearTimeout(expansionTimer.current);
      expansionTimer.current = null;
    }
    setIsExpanding(false);
    setIsMinimizing(true);
    if (minimizeFrame.current !== null) {
      cancelAnimationFrame(minimizeFrame.current);
    }
    // Render the card inside the native modal first. The parent switches to
    // its collapsed state only on the next frame, so there is no empty frame
    // between the sheet beginning to close and the card becoming visible.
    minimizeFrame.current = requestAnimationFrame(() => {
      minimizeFrame.current = null;
      onMinimize?.();
    });
    return true;
  }, [onMinimize]);

  const submitDecision = useCallback(
    async (decision: () => Promise<boolean>) => {
      if (decisionSent.current) {
        return false;
      }

      decisionSent.current = true;
      setDecisionPending(true);
      const success = await decision();
      if (!success) {
        decisionSent.current = false;
        setDecisionPending(false);
      }
      return success;
    },
    [],
  );

  useEffect(() => {
    const deadlineAt = getDeadlineAt();
    const updateTimer = () => {
      setSecondsLeft(getUrgentDecisionSecondsLeft(deadlineAt));
    };
    updateTimer();
    const timer = setInterval(updateTimer, 250);

    return () => clearInterval(timer);
  }, [getDeadlineAt]);

  useEffect(() => {
    if (
      secondsLeft === 0 &&
      !timeoutSent.current &&
      !decisionSent.current
    ) {
      timeoutSent.current = true;
      // A timed-out offer cannot become actionable again. The backend worker
      // remains authoritative if the client-side recovery request is delayed
      // or unavailable, so do not retry and churn the closing presentation.
      void submitDecision(onTimeout);
    }
  }, [decisionPending, onTimeout, secondsLeft, submitDecision]);

  const minutes = Math.floor(secondsLeft / 60)
    .toString()
    .padStart(2, '0');
  const seconds = (secondsLeft % 60).toString().padStart(2, '0');

  const closeRejection = () => {
    setShowRejection(false);
    setHasTriedToContinue(false);
    setSelectedReason(null);
    setComment('');
  };
  const returnToRejectionFromBreakdown = () => {
    setShowBreakdownPage(false);
    setOpenBreakdownConfirmationAfterClose(false);
    setHasTriedBreakdownContinue(false);
    setBreakdownReason(null);
    setBreakdownComment('');
  };
  const handleUrgentModalClosed = () => {
    if (openBreakdownConfirmationAfterClose) {
      setOpenBreakdownConfirmationAfterClose(false);
      setShowBreakdownConfirmation(true);
      return;
    }
    if (!visible && !minimized) {
      onClosed?.();
    }
  };
  const handleBreakdownConfirmationClosed = () => {
    if (returnToBreakdownPickerAfterClose) {
      setReturnToBreakdownPickerAfterClose(false);
      setShowBreakdownPage(true);
      return;
    }
    if (!visible) {
      onClosed?.();
    }
  };
  const isFollowUpModalOpen = openBreakdownConfirmationAfterClose
    || returnToBreakdownPickerAfterClose
    || showBreakdownConfirmation;
  const modalPage = showBreakdownPage
    ? 'breakdown'
    : showRejection
      ? 'rejection'
      : 'offer';
  const requiresRejectionComment = selectedReason === 'other';
  const canConfirmRejection = Boolean(selectedReason) && (
    !requiresRejectionComment || Boolean(comment.trim())
  );
  const shouldShowRejectionCommentError =
    hasTriedToContinue && requiresRejectionComment && !comment.trim();
  const requiresBreakdownComment = breakdownReason === 'other';
  const canConfirmBreakdown = Boolean(breakdownReason) && (
    !requiresBreakdownComment || Boolean(breakdownComment.trim())
  );
  const shouldShowBreakdownCommentError =
    hasTriedBreakdownContinue && requiresBreakdownComment && !breakdownComment.trim();
  const collapsedCard = (
    <Pressable
      accessibilityLabel={`Очікує відповіді на терміновий рейс ${trip.orderNumber}`}
      accessibilityRole="button"
      onPress={handleExpand}
      style={[styles.collapsedBanner, { bottom: insets.bottom + 68 }]}
    >
      <View style={styles.collapsedCopy}>
        <Text style={styles.collapsedEyebrow}>Очікує відповіді</Text>
        <Text style={styles.collapsedTitle}>{trip.orderNumber}</Text>
      </View>
      <Text style={styles.collapsedTimer}>{minutes}:{seconds}</Text>
      <Text style={styles.collapsedAction}>Відкрити</Text>
    </Pressable>
  );
  const showTransitionCard = minimized || isExpanding || isMinimizing;
  const modalVisible = visible && !minimized && !isMinimizing && !isFollowUpModalOpen;

  return (
    <>
      {minimized ? collapsedCard : null}

      <DriverModal
          dismissible={!loading}
          eyebrow={modalPage === 'offer' ? 'ТЕРМІНОВЕ ПРИЗНАЧЕННЯ' : undefined}
          footer={
            modalPage === 'breakdown' ? (
              <View style={styles.footer}>
                <ActionButton
                  disabled={!breakdownReason}
                  loading={loading || decisionPending}
                  onPress={() => {
                    setHasTriedBreakdownContinue(true);
                    if (!canConfirmBreakdown) {
                      return;
                    }
                    setOpenBreakdownConfirmationAfterClose(true);
                    setShowBreakdownPage(false);
                  }}
                  variant="danger"
                >
                  Продовжити
                </ActionButton>
                <ActionButton
                  disabled={loading}
                  onPress={returnToRejectionFromBreakdown}
                  variant="secondary"
                >
                  Назад
                </ActionButton>
              </View>
            ) : showRejection ? (
              <View style={styles.footer}>
                <ActionButton
                  disabled={!selectedReason}
                  loading={loading || decisionPending}
                  onPress={() => {
                    setHasTriedToContinue(true);
                    if (!canConfirmRejection || !selectedReason) {
                      return;
                    }
                    if (selectedReason === 'vehicle_problem') {
                      setHasTriedToContinue(false);
                      setComment('');
                      setShowBreakdownPage(true);
                      return;
                    }
                    void submitDecision(() => onReject(selectedReason, comment));
                  }}
                  variant="danger"
                >
                  Підтвердити відмову
                </ActionButton>
                <ActionButton disabled={loading} onPress={closeRejection} variant="secondary">
                  Скасувати
                </ActionButton>
              </View>
            ) : (
              <View style={styles.footer}>
                <View style={styles.footerActions}>
                  <View style={styles.footerActionCell}>
                    <ActionButton
                      disabled={secondsLeft === 0}
                      loading={loading || decisionPending}
                      onPress={() => void submitDecision(onAccept)}
                    >
                      Прийняти рейс
                    </ActionButton>
                  </View>
                  <View style={styles.footerActionCell}>
                    <ActionButton
                      disabled={loading || decisionPending || secondsLeft === 0}
                      onPress={() => setShowRejection(true)}
                      variant="danger"
                    >
                      Відмовитися
                    </ActionButton>
                  </View>
                </View>
                <ActionButton
                  accessibilityLabel="Згорнути термінове призначення"
                  onPress={handleMinimize}
                  variant="ghost"
                >
                  Згорнути пропозицію
                </ActionButton>
              </View>
            )
          }
          // Collapsing is a presentation-only change. Keep the modal mounted
          // and suppress the close callback so it cannot be mistaken for a
          // completed urgent-order decision.
          onClosed={handleUrgentModalClosed}
          onRequestClose={modalPage === 'breakdown'
            ? () => {
              returnToRejectionFromBreakdown();
              return true;
            }
            : showRejection
              ? () => {
                closeRejection();
                return true;
              }
              : handleMinimize}
          contentTransitionKey={modalPage}
          showCloseButton={modalPage !== 'offer'}
          title={modalPage === 'breakdown'
            ? 'Що сталося з бортом?'
            : showRejection
              ? 'Причина відмови'
              : `Новий рейс ${trip.orderNumber}`}
          underlay={showTransitionCard ? collapsedCard : null}
          visible={modalVisible}
        >
          {modalPage === 'breakdown' ? (
            <>
              <Text style={styles.rejectionDescription}>
                Після підтвердження борт стане несправним, ваша зміна завершиться,
                а замовлення повернеться логісту.
              </Text>
              <View style={styles.options}>
                {breakdownReasonOptions.map((option) => {
                  const isSelected = option.value === breakdownReason;
                  return (
                    <Pressable
                      accessibilityLabel={`Причина поломки: ${option.label}`}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: isSelected }}
                      key={option.value}
                      onPress={() => {
                        setHasTriedBreakdownContinue(false);
                        setBreakdownReason(option.value);
                        if (option.value !== 'other') {
                          setBreakdownComment('');
                        }
                      }}
                      style={({ pressed }) => [
                        styles.option,
                        isSelected && styles.optionSelected,
                        pressed && styles.optionPressed,
                      ]}
                    >
                      <View style={[styles.radio, isSelected && styles.radioSelected]}>
                        {isSelected ? <View style={styles.radioInner} /> : null}
                      </View>
                      <Text style={[styles.optionText, isSelected && styles.optionTextSelected]}>
                        {option.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              {requiresBreakdownComment ? (
                <>
                  <TextInput
                    accessibilityLabel="Короткий опис іншої поломки"
                    multiline
                    onChangeText={(value) => {
                      setHasTriedBreakdownContinue(false);
                      setBreakdownComment(value);
                    }}
                    placeholder="Коротко опишіть причину"
                    placeholderTextColor={colors.textMuted}
                    style={[styles.input, shouldShowBreakdownCommentError && styles.inputError]}
                    value={breakdownComment}
                  />
                  {shouldShowBreakdownCommentError ? (
                    <Text accessibilityRole="alert" style={styles.validationError}>
                      Коротко опишіть іншу причину
                    </Text>
                  ) : null}
                </>
              ) : null}
            </>
          ) : showRejection ? (
            <>
              <Text style={styles.rejectionDescription}>
                Причина буде збережена та одразу передана логісту.
              </Text>
              <View style={styles.options}>
                {rejectionOptions.map((option) => {
                  const isSelected = option.value === selectedReason;
                  return (
                    <Pressable
                      accessibilityLabel={`Причина: ${option.label}`}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: isSelected }}
                      key={option.value}
                      onPress={() => {
                        setHasTriedToContinue(false);
                        setSelectedReason(option.value);
                        if (option.value !== 'other') {
                          setComment('');
                        }
                      }}
                      style={({ pressed }) => [
                        styles.option,
                        isSelected && styles.optionSelected,
                        pressed && styles.optionPressed,
                      ]}
                    >
                      <View style={[styles.radio, isSelected && styles.radioSelected]}>
                        {isSelected ? <View style={styles.radioInner} /> : null}
                      </View>
                      <Text style={[styles.optionText, isSelected && styles.optionTextSelected]}>
                        {option.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              {requiresRejectionComment ? (
                <>
                  <TextInput
                    accessibilityLabel="Короткий опис іншої причини"
                    multiline
                    onChangeText={(value) => {
                      setHasTriedToContinue(false);
                      setComment(value);
                    }}
                    placeholder="Коротко опишіть причину"
                    placeholderTextColor={colors.textMuted}
                    style={[styles.input, shouldShowRejectionCommentError && styles.inputError]}
                    value={comment}
                  />
                  {shouldShowRejectionCommentError ? (
                    <Text accessibilityRole="alert" style={styles.validationError}>
                      Коротко опишіть іншу причину
                    </Text>
                  ) : null}
                </>
              ) : null}
            </>
          ) : (
            <>
          <View style={styles.timerCard}>
            <Text style={styles.timerLabel}>Час на відповідь</Text>
            <Text style={styles.timerValue}>{minutes}:{seconds}</Text>
          </View>

          <View style={styles.summaryGrid}>
            <View style={styles.summaryItem}>
              <Text style={styles.metaLabel}>Подача</Text>
              <Text style={styles.metaValue}>{formatTime(trip.scheduledAt)}</Text>
            </View>
            <View style={styles.summaryItem}>
              <Text style={styles.metaLabel}>Операція</Text>
              <Text style={styles.metaValue}>{trip.operationName}</Text>
            </View>
            <View style={styles.summaryItem}>
              <Text style={styles.metaLabel}>Статус</Text>
              <Text style={styles.metaValue}>{trip.serviceClass === 'vip' ? 'VIP' : 'Стандарт'}</Text>
            </View>
          </View>

          <View style={styles.routeCard}>
            <View style={styles.routeRow}>
              <View style={styles.pickupDot} />
              <View style={styles.routeCopy}>
                <Text style={styles.routeLabel}>Адреса подачі</Text>
                <Text style={styles.routeValue}>{trip.pickupAddress}</Text>
              </View>
            </View>
            <View style={styles.routeLine} />
            <View style={styles.routeRow}>
              <View style={styles.destinationDot} />
              <View style={styles.routeCopy}>
                <Text style={styles.routeLabel}>Місце доставки</Text>
                <Text style={styles.routeValue}>{trip.destinationAddress}</Text>
              </View>
            </View>
          </View>

          <View style={styles.commentCard}>
            <Text style={styles.metaLabel}>Коментар диспетчера</Text>
            <Text style={styles.commentText}>{getDispatcherCommentLabel(trip.dispatcherComment)}</Text>
          </View>

          <Text style={styles.privacyNote}>
            Контакт клієнта стане доступним після прийняття рейсу.
          </Text>
            </>
          )}
        </DriverModal>

      <ConfirmModal
        cancelLabel="Повернутися"
        confirmLabel="Підтвердити поломку"
        description="Борт буде переведено в ремонт, ваша зміна завершиться, а термінове замовлення повернеться логісту для нового призначення."
        destructive
        loading={loading || decisionPending}
        onCancel={() => {
          setReturnToBreakdownPickerAfterClose(true);
          setShowBreakdownConfirmation(false);
        }}
        onConfirm={() => {
          if (breakdownReason) {
            void submitDecision(() => onReportVehicleProblem(breakdownReason, breakdownComment));
          }
        }}
        title="Підтвердити несправність?"
        onClosed={handleBreakdownConfirmationClosed}
        visible={visible && !minimized && showBreakdownConfirmation}
      />
    </>
  );
}

const styles = StyleSheet.create({
  collapsedBanner: {
    position: 'absolute',
    bottom: 68,
    left: 16,
    right: 16,
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: colors.danger,
    borderRadius: 16,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 11,
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  collapsedCopy: { flex: 1, minWidth: 0 },
  collapsedEyebrow: { color: colors.danger, fontSize: 10, fontWeight: '800' },
  collapsedTitle: { marginTop: 2, color: colors.text, fontSize: 14, fontWeight: '800' },
  collapsedTimer: { color: colors.danger, fontSize: 16, fontWeight: '800' },
  collapsedAction: { color: colors.primary, fontSize: 12, fontWeight: '800' },
  footer: { gap: 10 },
  rejectionDescription: {
    color: colors.textSecondary,
    fontSize: 14,
    lineHeight: 21,
  },
  options: {
    marginTop: 17,
    gap: 9,
  },
  option: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: colors.borderInteractive,
    borderRadius: 14,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
  },
  optionSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySofter,
  },
  optionPressed: { opacity: 0.78 },
  radio: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.borderInteractive,
    borderRadius: 99,
  },
  radioSelected: { borderColor: colors.primary },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 99,
    backgroundColor: colors.primary,
  },
  optionText: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
  },
  optionTextSelected: {
    color: colors.primary,
    fontWeight: '800',
  },
  input: {
    minHeight: 96,
    marginTop: 12,
    borderWidth: 1,
    borderColor: colors.borderInteractive,
    borderRadius: 14,
    backgroundColor: colors.surface,
    color: colors.text,
    fontSize: 14,
    lineHeight: 20,
    padding: 14,
    textAlignVertical: 'top',
  },
  inputError: { borderColor: colors.dangerBorder },
  validationError: {
    marginTop: 6,
    color: colors.dangerStrong,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  footerActions: { flexDirection: 'row', gap: 10 },
  footerActionCell: { flex: 1, minWidth: 0 },
  timerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 16,
    backgroundColor: colors.dangerSoft,
    padding: 15,
  },
  timerLabel: { color: colors.dangerStrong, fontSize: 13, fontWeight: '700' },
  timerValue: { color: colors.danger, fontSize: 24, fontWeight: '800' },
  summaryGrid: { marginTop: 14, flexDirection: 'row', gap: 8 },
  summaryItem: {
    flex: 1,
    minHeight: 76,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 14,
    backgroundColor: colors.surface,
    padding: 11,
  },
  metaLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '700' },
  metaValue: { marginTop: 5, color: colors.text, fontSize: 13, fontWeight: '800' },
  routeCard: {
    marginTop: 14,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 17,
    backgroundColor: colors.surface,
    padding: 16,
  },
  routeRow: { flexDirection: 'row', gap: 12 },
  routeCopy: { flex: 1 },
  routeLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '700' },
  routeValue: { marginTop: 3, color: colors.text, fontSize: 14, fontWeight: '700', lineHeight: 20 },
  pickupDot: { width: 11, height: 11, marginTop: 3, borderRadius: 99, backgroundColor: colors.primary },
  destinationDot: { width: 11, height: 11, marginTop: 3, borderRadius: 3, backgroundColor: colors.routeDestination },
  routeLine: { width: 2, height: 23, marginLeft: 4, marginVertical: 3, backgroundColor: colors.border },
  commentCard: { marginTop: 14, borderWidth: 1, borderColor: colors.borderSubtle, borderRadius: 15, backgroundColor: colors.primarySoft, padding: 14 },
  commentText: { marginTop: 5, color: colors.textSecondary, fontSize: 13, lineHeight: 20 },
  privacyNote: { marginTop: 14, color: colors.textMuted, fontSize: 12, lineHeight: 18 },
});
