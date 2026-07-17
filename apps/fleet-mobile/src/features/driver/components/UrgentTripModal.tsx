import type { DriverTrip, UrgentRejectionReason } from '@project-fleet/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ActionButton } from '@/components/ActionButton';

import { formatTime, getUrgentDecisionSecondsLeft } from '../driverUtils';
import { DriverModal } from './DriverModal';
import { ReasonPickerModal } from './ReasonPickerModal';

const RESPONSE_TIME_MS = 90_000;
const RESPONSE_TIME_SECONDS = RESPONSE_TIME_MS / 1_000;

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
  const [secondsLeft, setSecondsLeft] = useState(RESPONSE_TIME_SECONDS);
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
    const deadlineAt = Date.now() + RESPONSE_TIME_MS;
    const updateTimer = () => {
      setSecondsLeft(getUrgentDecisionSecondsLeft(deadlineAt));
    };
    const timer = setInterval(updateTimer, 250);

    return () => clearInterval(timer);
  }, []);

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

  return (
    <>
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
        visible={!showRejection}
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
        visible={showRejection}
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
    borderRadius: 16,
    backgroundColor: '#FCE7E5',
    padding: 15,
  },
  timerLabel: { color: '#93423D', fontSize: 13, fontWeight: '700' },
  timerValue: { color: '#9D302A', fontSize: 24, fontWeight: '800' },
  summaryGrid: { marginTop: 14, flexDirection: 'row', gap: 8 },
  summaryItem: {
    flex: 1,
    minHeight: 76,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#DFE6EC',
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    padding: 11,
  },
  metaLabel: { color: '#80909E', fontSize: 10, fontWeight: '700' },
  metaValue: { marginTop: 5, color: '#1D3549', fontSize: 13, fontWeight: '800' },
  routeCard: {
    marginTop: 14,
    borderWidth: 1,
    borderColor: '#DFE6EC',
    borderRadius: 17,
    backgroundColor: '#FFFFFF',
    padding: 16,
  },
  routeRow: { flexDirection: 'row', gap: 12 },
  routeCopy: { flex: 1 },
  routeLabel: { color: '#80909E', fontSize: 10, fontWeight: '700' },
  routeValue: { marginTop: 3, color: '#20394E', fontSize: 14, fontWeight: '700', lineHeight: 20 },
  pickupDot: { width: 11, height: 11, marginTop: 3, borderRadius: 99, backgroundColor: '#2F6F9F' },
  destinationDot: { width: 11, height: 11, marginTop: 3, borderRadius: 3, backgroundColor: '#D36843' },
  routeLine: { width: 2, height: 23, marginLeft: 4, marginVertical: 3, backgroundColor: '#D8E2EA' },
  commentCard: { marginTop: 14, borderRadius: 15, backgroundColor: '#E9F0F6', padding: 14 },
  commentText: { marginTop: 5, color: '#4D6579', fontSize: 13, lineHeight: 20 },
  privacyNote: { marginTop: 14, color: '#738595', fontSize: 12, lineHeight: 18 },
});
