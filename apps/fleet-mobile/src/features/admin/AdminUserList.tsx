import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors } from '@/constants/theme';

import {
  type AdminUserDisplayStatus,
  type AdminUserListItem,
  adminUserRoleLabels,
  adminUserStatusLabels,
  formatAdminUserPhone,
  getAdminUserInitials,
  isAdminWorkerRole,
} from './adminUsersModel';
import type { VehicleDto } from './adminVehiclesModel';

export interface AdminUserListEntry {
  user: AdminUserListItem;
  vehicle: VehicleDto | null;
}

const statusTone: Record<
  AdminUserDisplayStatus,
  'danger' | 'muted' | 'success'
> = {
  inactive: 'muted',
  offline: 'muted',
  on_shift: 'success',
  online: 'success',
  password_change_required: 'danger',
};

export function AdminUserRow({
  isFirst = false,
  isLast,
  onPress,
  user,
  vehicle,
  virtualized = false,
}: {
  isFirst?: boolean;
  isLast: boolean;
  onPress(): void;
  user: AdminUserListItem;
  vehicle: VehicleDto | null;
  virtualized?: boolean;
}) {
  const roleLabel = isAdminWorkerRole(user.role)
    ? adminUserRoleLabels[user.role]
    : '';
  const contact =
    formatAdminUserPhone(user.phone) ?? user.email ?? 'Контакт не вказано';

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.userRow,
        virtualized && styles.virtualizedRow,
        virtualized && isFirst && styles.virtualizedRowFirst,
        virtualized && isLast && styles.virtualizedRowLast,
        !isLast && styles.rowDivider,
        pressed && styles.pressed,
      ]}
    >
      <UserAvatar fullName={user.fullName} url={user.avatarUrl} />
      <View style={styles.userCopy}>
        <Text maxFontSizeMultiplier={1.15} numberOfLines={1} style={styles.userName}>
          {user.fullName}
        </Text>
        <Text maxFontSizeMultiplier={1.15} numberOfLines={1} style={styles.userRole}>
          {roleLabel}
        </Text>
        <Text maxFontSizeMultiplier={1.15} numberOfLines={2} style={styles.userContact}>
          {contact}
        </Text>
        {vehicle ? (
          <Text
            maxFontSizeMultiplier={1.15}
            numberOfLines={1}
            style={styles.userVehicle}
          >
            Борт: {vehicle.registrationNumber}
          </Text>
        ) : null}
      </View>
      <AdminUserStatusBadge status={user.status} />
      <Text style={styles.userChevron}>›</Text>
    </Pressable>
  );
}

function UserAvatar({
  fullName,
  url,
}: {
  fullName: string;
  url: string | null;
}) {
  const [hasImageError, setHasImageError] = useState(false);
  const imageUrl = url && !hasImageError ? url : null;

  return (
    <View style={styles.avatar}>
      {imageUrl ? (
        <Image
          accessibilityIgnoresInvertColors
          onError={() => setHasImageError(true)}
          source={{ uri: imageUrl }}
          style={styles.avatarImage}
        />
      ) : (
        <Text maxFontSizeMultiplier={1.1} style={styles.avatarInitials}>
          {getAdminUserInitials(fullName)}
        </Text>
      )}
    </View>
  );
}

function AdminUserStatusBadge({
  status,
}: {
  status: AdminUserDisplayStatus;
}) {
  const tone = statusTone[status];

  return (
    <View
      style={[
        styles.statusBadge,
        tone === 'success' && styles.statusBadgeSuccess,
        tone === 'danger' && styles.statusBadgeDanger,
        tone === 'muted' && styles.statusBadgeMuted,
      ]}
    >
      <Text
        maxFontSizeMultiplier={1.1}
        numberOfLines={2}
        style={[
          styles.statusText,
          tone === 'success' && styles.statusTextSuccess,
          tone === 'danger' && styles.statusTextDanger,
          tone === 'muted' && styles.statusTextMuted,
        ]}
      >
        {adminUserStatusLabels[status]}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  userRow: {
    minHeight: 74,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
  },
  virtualizedRow: {
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.surface,
    paddingHorizontal: 13,
  },
  virtualizedRowFirst: {
    marginTop: 14,
    borderTopWidth: 1,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
  },
  virtualizedRowLast: {
    marginBottom: 4,
    borderBottomWidth: 1,
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18,
  },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: colors.divider },
  avatar: {
    width: 40,
    height: 40,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 99,
    backgroundColor: colors.primarySoft,
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarInitials: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '800',
  },
  userCopy: { flex: 1, minWidth: 0 },
  userName: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 17,
  },
  userRole: {
    marginTop: 2,
    color: colors.primaryText,
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 14,
  },
  userContact: {
    marginTop: 2,
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
    lineHeight: 14,
  },
  userVehicle: {
    marginTop: 2,
    color: colors.info,
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 14,
  },
  statusBadge: {
    maxWidth: 94,
    minHeight: 26,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 13,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  statusBadgeSuccess: { backgroundColor: colors.successSoft },
  statusBadgeDanger: { backgroundColor: colors.dangerSoft },
  statusBadgeMuted: { backgroundColor: colors.surfaceMuted },
  statusText: {
    fontSize: 10,
    fontWeight: '800',
    lineHeight: 12,
    textAlign: 'center',
  },
  statusTextSuccess: { color: colors.successStrong },
  statusTextDanger: { color: colors.danger },
  statusTextMuted: { color: colors.textMuted },
  userChevron: {
    flexShrink: 0,
    width: 10,
    color: colors.textSecondary,
    fontSize: 19,
    fontWeight: '400',
    lineHeight: 19,
  },
  pressed: { opacity: 0.78 },
});
