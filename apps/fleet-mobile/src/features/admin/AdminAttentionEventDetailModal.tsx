import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/constants/theme';
import { DriverModal } from '@/features/driver/components/DriverModal';

import {
  getAdminAttentionEventDetailPresentation,
  type AdminAttentionEventDetailPresentation,
} from './adminAttentionEventPresentation';
import type { AdminAttentionEvent } from './adminOverviewModel';

interface AdminAttentionEventDetailModalProps {
  event: AdminAttentionEvent | null;
  visible: boolean;
  onClose(): void;
  onClosed(): void;
  onOpenVehicle(vehicleId: string): void;
}

export function AdminAttentionEventDetailModal({
  event,
  onClose,
  onClosed,
  onOpenVehicle,
  visible,
}: AdminAttentionEventDetailModalProps) {
  const presentation = useMemo(
    () => (event ? getAdminAttentionEventDetailPresentation(event) : null),
    [event],
  );

  const openVehicle = () => {
    if (!presentation?.vehicleId) {
      return;
    }

    onOpenVehicle(presentation.vehicleId);
  };

  return (
    <DriverModal
      footer={
        presentation ? (
          <AdminAttentionEventDetailFooter
            canOpenVehicle={Boolean(presentation.vehicleId)}
            onClose={onClose}
            onOpenVehicle={openVehicle}
          />
        ) : null
      }
      onClose={onClose}
      onClosed={onClosed}
      title="Деталі події"
      visible={visible}
    >
      {presentation ? (
        <AdminAttentionEventDetailContent presentation={presentation} />
      ) : null}
    </DriverModal>
  );
}

function AdminAttentionEventDetailContent({
  presentation,
}: {
  presentation: AdminAttentionEventDetailPresentation;
}) {
  return (
    <View accessibilityRole="summary" style={styles.content}>
      <View style={styles.heroCard}>
        <View style={styles.heroTopRow}>
          <View style={styles.badge}>
            <Text maxFontSizeMultiplier={1.1} style={styles.badgeText}>
              {presentation.badge}
            </Text>
          </View>
          <Text maxFontSizeMultiplier={1.1} style={styles.timeChip}>
            {presentation.timeLabel}
          </Text>
        </View>
        <Text maxFontSizeMultiplier={1.15} style={styles.heroTitle}>
          {presentation.title}
        </Text>
        <Text maxFontSizeMultiplier={1.15} style={styles.heroSubtitle}>
          {presentation.subtitle}
        </Text>
      </View>

      <View style={styles.detailCard}>
        <DetailRow label="Проблема" value={presentation.problem} />
        <DetailRow
          label="Виявлено"
          secondary={presentation.actorText ?? undefined}
          value={presentation.detectedText}
        />
        {presentation.driverName ? (
          <DetailRow
            label="Водій"
            secondary={presentation.driverPhone ?? undefined}
            value={presentation.driverName}
          />
        ) : null}
        {presentation.comment ? (
          <DetailRow label="Коментар" value={presentation.comment} />
        ) : null}
        {presentation.updatedText ? (
          <DetailRow label="Останнє оновлення" value={presentation.updatedText} />
        ) : null}
      </View>
    </View>
  );
}

function DetailRow({
  label,
  secondary,
  value,
}: {
  label: string;
  secondary?: string;
  value: string;
}) {
  return (
    <View style={styles.detailRow}>
      <Text maxFontSizeMultiplier={1.1} style={styles.detailLabel}>
        {label}
      </Text>
      <Text maxFontSizeMultiplier={1.15} style={styles.detailValue}>
        {value}
      </Text>
      {secondary ? (
        <Text maxFontSizeMultiplier={1.15} style={styles.detailSecondary}>
          {secondary}
        </Text>
      ) : null}
    </View>
  );
}

function AdminAttentionEventDetailFooter({
  canOpenVehicle,
  onClose,
  onOpenVehicle,
}: {
  canOpenVehicle: boolean;
  onClose(): void;
  onOpenVehicle(): void;
}) {
  return (
    <>
      {canOpenVehicle ? (
        <Pressable
          accessibilityLabel="Перейти до картки борта"
          accessibilityRole="button"
          onPress={onOpenVehicle}
          style={({ pressed }) => [
            styles.secondaryButton,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.secondaryButtonText}>Перейти до борта</Text>
        </Pressable>
      ) : null}
      <Pressable
        accessibilityLabel="Закрити деталі події"
        accessibilityRole="button"
        onPress={onClose}
        style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
      >
        <Text style={styles.primaryButtonText}>Зрозуміло</Text>
      </Pressable>
    </>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: 14,
  },
  heroCard: {
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 22,
    backgroundColor: colors.surface,
    padding: 16,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  badge: {
    alignSelf: 'flex-start',
    borderRadius: 13,
    backgroundColor: colors.dangerSoft,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  badgeText: {
    color: colors.danger,
    fontSize: 12,
    fontWeight: '800',
  },
  timeChip: {
    flexShrink: 0,
    borderRadius: 12,
    backgroundColor: colors.primarySofter,
    color: colors.primaryText,
    overflow: 'hidden',
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 12,
    fontWeight: '800',
  },
  heroTitle: {
    marginTop: 14,
    color: colors.text,
    fontSize: 24,
    fontWeight: '800',
    lineHeight: 29,
  },
  heroSubtitle: {
    marginTop: 4,
    color: colors.textSecondary,
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 21,
  },
  detailCard: {
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 22,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  detailRow: {
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  detailLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  detailValue: {
    marginTop: 5,
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
    lineHeight: 22,
  },
  detailSecondary: {
    marginTop: 3,
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 19,
  },
  primaryButton: {
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    backgroundColor: colors.primary,
    paddingHorizontal: 18,
  },
  primaryButtonText: {
    color: colors.onPrimary,
    fontSize: 16,
    fontWeight: '800',
  },
  secondaryButton: {
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderInteractive,
    borderRadius: 18,
    backgroundColor: colors.surface,
    paddingHorizontal: 18,
  },
  secondaryButtonText: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: '800',
  },
  pressed: { opacity: 0.78 },
});
