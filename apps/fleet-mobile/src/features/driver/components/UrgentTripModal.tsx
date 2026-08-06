import type { DriverTrip, UrgentRejectionReason } from '@project-fleet/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { colors } from '@/constants/theme';

import { formatTime, getUrgentDecisionSecondsLeft } from '../driverUtils';
import { DriverModal } from './DriverModal';
import { ReasonPickerModal } from './ReasonPickerModal';
import { getUrgentTripModalPresentation } from './urgentTripModalPresentation';

const RESPONSE_TIME_MS = 5 * 60_000;

const rejectionOptions = [
  { value: 'cannot_complete', label: 'Не можу виконати рейс' },
  { value: 'vehicle_problem', label: 'Проблема з автомобілем' },
  { value: 'cannot_arrive_on_time', label: 'Не встигаю за часом' },
  { value: 'other', label: 'Інша причина' },
] as const satisfies readonly {
  value: Exclude<UrgentRejectionReason, 'timeout'>;
  label: string;
}[];

interface UrgentTripModalProps {
  trip: DriverTrip;
  loading: boolean;
  onAccept(): Promise<boolean>;
  onReject(reason: UrgentRejectionReason, comment?: string): Promise<boolean>;
  onTimeout(): Promise<boolean>;
}

export function UrgentTripModal({
  trip,
  loading,
  onAccept,
  onReject,
  onTimeout,
}: UrgentTripModalProps) {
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
  const [selectedReason, setSelectedReason] = useState<Exclude<
    UrgentRejectionReason,
    'timeout'
  > | null>(null);
  const [comment, setComment] = useState('');
  const timeoutSent = useRef(false);
  const decisionSent = useRef(false);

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
      void submitDecision(onTimeout).then((success) => {
        if (!success) {
          timeoutSent.current = false;
        }
      });
    }
  }, [decisionPending, onTimeout, secondsLeft, submitDecision]);

  const minutes = Math.floor(secondsLeft / 60)
    .toString()
    .padStart(2, '0');
  const seconds = (secondsLeft % 60).toString().padStart(2, '0');

  const closeRejection = () => {
    setShowRejection(false);
    setSelectedReason(null);
    setComment('');
  };
  const presentation = getUrgentTripModalPresentation(showRejection);

  return (
    <>
      {presentation.shouldRenderOfferModal ? (
        <DriverModal
          dismissible={false}
          eyebrow="ТЕРМІНОВЕ ПРИЗНАЧЕННЯ"
          footer={
            <View style={styles.footer}>
              <ActionButton
                disabled={secondsLeft === 0}
                loading={loading || decisionPending}
                onPress={() => void submitDecision(onAccept)}
              >
                Прийняти рейс
              </ActionButton>
              <ActionButton
                disabled={loading || decisionPending || secondsLeft === 0}
                onPress={() => setShowRejection(true)}
                variant="secondary"
              >
                Відмовитися
              </ActionButton>
            </View>
          }
          title={`Новий рейс ${trip.orderNumber}`}
          visible
        >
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
              <Text style={styles.metaLabel}>Габарит</Text>
              <Text style={styles.metaValue}>{trip.size === 'xl' ? 'XL' : 'Стандарт'}</Text>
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
            <Text style={styles.commentText}>{trip.dispatcherComment}</Text>
          </View>

          <Text style={styles.privacyNote}>
            Контакт клієнта стане доступним після прийняття рейсу.
          </Text>

        </DriverModal>
      ) : null}

      <ReasonPickerModal<Exclude<UrgentRejectionReason, 'timeout'>>
        comment={comment}
        confirmLabel="Підтвердити відмову"
        description="Причина буде збережена та одразу передана логісту."
        loading={loading || decisionPending}
        onCancel={closeRejection}
        onChangeComment={setComment}
        onConfirm={() => {
          if (selectedReason) {
            void submitDecision(() => onReject(selectedReason, comment));
          }
        }}
        onSelect={(reason) => {
          setSelectedReason(reason);
          if (reason !== 'other') {
            setComment('');
          }
        }}
        options={rejectionOptions}
        selectedReason={selectedReason}
        title="Причина відмови"
        visible={presentation.isRejectionModalVisible}
      />
    </>
  );
}

const styles = StyleSheet.create({
  footer: { gap: 10 },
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
