import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import { colors, shadows } from '@/constants/theme';
import { ConfirmModal } from '@/features/driver/components/ConfirmModal';
import { DriverModal } from '@/features/driver/components/DriverModal';

import { AdminOptionSheet } from './AdminOptionSheet';
import {
  type AdminUserAccountStatus,
  type AdminUserDetail,
  type AdminUserDisplayStatus,
  type AdminUserSystemStatus,
  type AdminUserSession,
  type AdminWorkerRole,
  type AdminUsersService,
  canUseAdminUsersCapability,
  adminUserAccountStatusLabels,
  adminUserRoleLabels,
  adminUserStatusLabels,
  adminUserSystemStatusLabels,
  formatAdminUserPhone,
  getAdminUserInitials,
} from './adminUsersModel';
import { copyTemporaryPasswordWithSystemClipboard } from './adminClipboardModel';
import { useAdminUserDetail } from './useAdminUserDetail';
import { useAdminUserSessions } from './useAdminUserSessions';
import { ResourceCompletedOrdersCard } from './ResourceCompletedOrdersCard';
import { useResourceOrderHistory } from './useResourceOrderHistory';
import type { ResourceOrderHistoryService } from '@/services/resources/resourceOrderHistoryService';
import {
  getCompletedOrdersPreview,
  RESOURCE_COMPLETED_ORDERS_PREVIEW_LIMIT,
} from './resourceOrderHistoryPresentation';
import { UserActivityCard } from './UserActivityCard';
import {
  getUserActivityPreview,
  getUserHistoryTitle,
  USER_HISTORY_PREVIEW_LIMIT,
} from './userHistoryPresentation';

interface AdminUserDetailScreenProps {
  bottomPadding: number;
  reloadKey: number;
  resourceOrderHistoryService: ResourceOrderHistoryService;
  service: AdminUsersService;
  userId: string;
  onBack(): void;
  onEditUser(userId: string): void;
  onOpenCompletedOrdersHistory(userId: string): void;
  onOpenUserHistory(userId: string): void;
  onUserMutated(): void;
}

const roleOptions = [
  { label: adminUserRoleLabels.driver, value: 'driver' },
  { label: adminUserRoleLabels.logist, value: 'logist' },
  { label: adminUserRoleLabels.dispatcher, value: 'dispatcher' },
] as const satisfies readonly { label: string; value: AdminWorkerRole }[];

type PasswordCopyStatus = 'idle' | 'copied' | 'failed';

const formatActivityCount = (count: number) =>
  count === 1 ? '1 подія' : `${count} події`;

export function AdminUserDetailScreen({
  bottomPadding,
  reloadKey,
  resourceOrderHistoryService,
  service,
  userId,
  onBack,
  onEditUser,
  onOpenCompletedOrdersHistory,
  onOpenUserHistory,
  onUserMutated,
}: AdminUserDetailScreenProps) {
  const {
    actionError,
    actionLoading,
    activateUser,
    clearActionError,
    deactivateUser,
    refresh,
    resetPassword,
    status,
    updateUserRole,
    user,
  } = useAdminUserDetail(userId, reloadKey, service);
  const {
    error: sessionsError,
    isCommandBusy: isSessionsCommandBusy,
    refresh: refreshSessions,
    revokeAll,
    revokeSession,
    sessions,
    status: sessionsStatus,
  } = useAdminUserSessions(userId, reloadKey, service);
  const completedOrders = useResourceOrderHistory({
    resourceId: userId,
    resourceType: 'driver',
    service: resourceOrderHistoryService,
  });
  const [actionsVisible, setActionsVisible] = useState(false);
  const [editAfterActionsClose, setEditAfterActionsClose] = useState(false);
  const [activationConfirm, setActivationConfirm] = useState<
    'activate' | 'deactivate' | null
  >(null);
  const [passwordCopyStatus, setPasswordCopyStatus] =
    useState<PasswordCopyStatus>('idle');
  const [pendingRole, setPendingRole] = useState<AdminWorkerRole | null>(null);
  const [roleAfterSheetClose, setRoleAfterSheetClose] =
    useState<AdminWorkerRole | null>(null);
  const [resetConfirmVisible, setResetConfirmVisible] = useState(false);
  const [roleSheetVisible, setRoleSheetVisible] = useState(false);
  const [sessionConfirm, setSessionConfirm] = useState<
    { sessionId: string; type: 'one' } | { type: 'all' } | null
  >(null);
  const [temporaryPassword, setTemporaryPassword] = useState<string | null>(
    null,
  );
  const [
    temporaryPasswordAfterConfirmClose,
    setTemporaryPasswordAfterConfirmClose,
  ] = useState<string | null>(null);

  const isActionBusy = actionLoading !== null;
  const isRefreshing = status === 'refreshing';
  const isInitialLoading = status === 'loading' && !user;
  const canEdit = canUseAdminUsersCapability(service, 'edit');
  const canManageActivation = canUseAdminUsersCapability(
    service,
    'activation',
  );
  const canResetPassword = canUseAdminUsersCapability(
    service,
    'reset_password',
  );
  const canChangeRole = canUseAdminUsersCapability(service, 'role');
  const canManageSessions = canUseAdminUsersCapability(service, 'sessions');
  const canMutate =
    canEdit || canManageActivation || canResetPassword || canChangeRole;

  const completeMutation = () => {
    onUserMutated();
    void refreshSessions();
  };

  const confirmSessionRevoke = async () => {
    if (!sessionConfirm) {
      return;
    }
    const didRevoke =
      sessionConfirm.type === 'all'
        ? await revokeAll()
        : await revokeSession(sessionConfirm.sessionId);
    if (didRevoke) {
      setSessionConfirm(null);
    }
  };

  const confirmResetPassword = async () => {
    const result = await resetPassword();
    if (!result) {
      return;
    }

    completeMutation();
    setResetConfirmVisible(false);
    setPasswordCopyStatus('idle');
    setTemporaryPasswordAfterConfirmClose(result.temporaryPassword);
  };

  const confirmRoleChange = async () => {
    if (!pendingRole) {
      return;
    }

    const updatedUser = await updateUserRole(pendingRole);
    if (!updatedUser) {
      return;
    }

    completeMutation();
    setPendingRole(null);
    setRoleSheetVisible(false);
  };

  const confirmActivationChange = async () => {
    const updatedUser =
      activationConfirm === 'activate'
        ? await activateUser()
        : await deactivateUser();

    if (!updatedUser) {
      return;
    }

    completeMutation();
    setActivationConfirm(null);
  };

  const closeTemporaryPassword = () => {
    setTemporaryPassword(null);
    setPasswordCopyStatus('idle');
  };

  const copyTemporaryPassword = async () => {
    const result =
      await copyTemporaryPasswordWithSystemClipboard(temporaryPassword);
    const message =
      result === 'copied'
        ? 'Пароль скопійовано'
        : 'Не вдалося скопіювати пароль';

    setPasswordCopyStatus(result === 'copied' ? 'copied' : 'failed');
    AccessibilityInfo.announceForAccessibility(message);
  };

  const openEditUser = () => {
    setEditAfterActionsClose(true);
    setActionsVisible(false);
  };

  const finishActionsClose = () => {
    if (!editAfterActionsClose) {
      return;
    }

    setEditAfterActionsClose(false);
    onEditUser(userId);
  };

  const finishResetConfirmClose = () => {
    if (!temporaryPasswordAfterConfirmClose) {
      return;
    }

    setTemporaryPassword(temporaryPasswordAfterConfirmClose);
    setTemporaryPasswordAfterConfirmClose(null);
  };

  const finishRoleSheetClose = () => {
    if (!roleAfterSheetClose) {
      return;
    }

    setPendingRole(roleAfterSheetClose);
    setRoleAfterSheetClose(null);
  };

  return (
    <>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: bottomPadding + 18 },
        ]}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            onRefresh={() => {
              void refresh();
              void completedOrders.refresh();
            }}
            refreshing={isRefreshing}
            tintColor={colors.primary}
          />
        }
        showsVerticalScrollIndicator={false}
        style={styles.scroll}
      >
        <AdminUserDetailHeader
          onBack={onBack}
          onOpenActions={() => setActionsVisible(true)}
          showActions={canMutate}
        />

        {isInitialLoading ? (
          <AdminUserStateCard title="Завантажуємо користувача">
            <ActivityIndicator color={colors.primary} />
          </AdminUserStateCard>
        ) : null}

        {status === 'error' ? (
          <AdminUserStateCard
            actionLabel="Спробувати ще раз"
            onAction={() => void refresh()}
            title="Не вдалося завантажити дані користувача"
          >
            <Text style={styles.stateDescription}>
              Перевірте підключення і повторіть спробу.
            </Text>
          </AdminUserStateCard>
        ) : null}

        {status === 'not_found' ? (
          <AdminUserStateCard
            actionLabel="Повернутися до списку"
            onAction={onBack}
            title="Користувача не знайдено"
          >
            <Text style={styles.stateDescription}>
              Працівник міг бути недоступний або роль не підтримується.
            </Text>
          </AdminUserStateCard>
        ) : null}

        {user && status !== 'error' && status !== 'not_found' ? (
          <>
            <AdminUserProfileCard user={user} />

            {canMutate ? (
              <>
                <Text style={styles.sectionTitle}>Дії</Text>
                <AdminUserActionsCard
                  actionLoading={actionLoading}
                  canActivate={canManageActivation}
                  canChangeRole={canChangeRole}
                  canDeactivate={canManageActivation}
                  canResetPassword={canResetPassword}
                  isInactive={user.accountStatus === 'inactive'}
                  onActivate={() => {
                    clearActionError();
                    setActivationConfirm('activate');
                  }}
                  onChangeRole={() => {
                    clearActionError();
                    setRoleSheetVisible(true);
                  }}
                  onDeactivate={() => {
                    clearActionError();
                    setActivationConfirm('deactivate');
                  }}
                  onResetPassword={() => {
                    clearActionError();
                    setResetConfirmVisible(true);
                  }}
                />

                {actionError ? (
                  <View accessibilityRole="alert" style={styles.actionErrorCard}>
                    <Text style={styles.actionErrorText}>{actionError}</Text>
                  </View>
                ) : null}
              </>
            ) : null}

            <AdminUserSectionHeader
              actionLabel={
                user.activity.length > USER_HISTORY_PREVIEW_LIMIT
                  ? 'Вся історія'
                  : undefined
              }
              onAction={
                user.activity.length > USER_HISTORY_PREVIEW_LIMIT
                  ? () => onOpenUserHistory(user.id)
                  : undefined
              }
              title={getUserHistoryTitle(user.role)}
            />
            <UserActivityCard activity={getUserActivityPreview(user.activity)} />

            {user.role === 'driver' ? (
              <>
                <AdminUserSectionHeader
                  actionLabel={
                    completedOrders.items.length > RESOURCE_COMPLETED_ORDERS_PREVIEW_LIMIT
                      ? 'Вся історія'
                      : undefined
                  }
                  onAction={
                    completedOrders.items.length > RESOURCE_COMPLETED_ORDERS_PREVIEW_LIMIT
                      ? () => onOpenCompletedOrdersHistory(user.id)
                      : undefined
                  }
                  title={`Виконані замовлення (${completedOrders.items.length})`}
                />
                <ResourceCompletedOrdersCard
                  items={getCompletedOrdersPreview(completedOrders.items)}
                  resourceType="driver"
                  status={completedOrders.status}
                />
              </>
            ) : null}

            {canManageSessions ? (
              <>
                <Text style={styles.sectionTitle}>Сесії</Text>
                <AdminUserSessionsCard
                  error={sessionsError}
                  isCommandBusy={isSessionsCommandBusy}
                  isRefreshing={sessionsStatus === 'refreshing'}
                  onRefresh={() => void refreshSessions()}
                  onRevokeAll={() => setSessionConfirm({ type: 'all' })}
                  onRevokeOne={(sessionId) =>
                    setSessionConfirm({ sessionId, type: 'one' })
                  }
                  sessions={sessions}
                  status={sessionsStatus}
                />
              </>
            ) : null}
          </>
        ) : null}
      </ScrollView>

      {canMutate ? (
        <DriverModal
          onClose={() => setActionsVisible(false)}
          onClosed={finishActionsClose}
          title="Додаткові дії"
          visible={actionsVisible}
        >
          {canEdit ? (
            <AdminUserMenuRow
              accessibilityLabel="Редагувати дані"
              iconFallback="✎"
              iconName={{ ios: 'square.and.pencil', android: 'edit', web: 'edit' }}
              label="Редагувати дані"
              onPress={openEditUser}
            />
          ) : null}
        </DriverModal>
      ) : null}

      <ConfirmModal
        confirmLabel="Скинути пароль"
        description="Поточні сесії користувача буде завершено. Для наступного входу знадобиться новий тимчасовий пароль."
        loading={actionLoading === 'reset_password'}
        onCancel={() => {
          if (!isActionBusy) {
            setResetConfirmVisible(false);
          }
        }}
        onConfirm={() => void confirmResetPassword()}
        onClosed={finishResetConfirmClose}
        title="Скинути пароль користувача?"
        visible={resetConfirmVisible}
      />

      <ResetPasswordResultModal
        onClose={closeTemporaryPassword}
        onCopy={() => void copyTemporaryPassword()}
        copyStatus={passwordCopyStatus}
        temporaryPassword={temporaryPassword}
      />

      <ChangeUserRoleSheet
        actionError={actionError}
        currentRole={user?.role}
        loading={actionLoading === 'update_role'}
        onClosed={finishRoleSheetClose}
        onClose={() => {
          if (!isActionBusy) {
            setRoleSheetVisible(false);
            setPendingRole(null);
          }
        }}
        onSelectRole={(role) => {
          clearActionError();
          if (user?.role === role) {
            setRoleSheetVisible(false);
            return;
          }

          setRoleAfterSheetClose(role);
          setRoleSheetVisible(false);
        }}
        visible={roleSheetVisible}
      />

      <ConfirmModal
        destructive={activationConfirm === 'deactivate'}
        confirmLabel={
          activationConfirm === 'activate' ? 'Активувати' : 'Деактивувати'
        }
        description={
          activationConfirm === 'activate'
            ? 'Користувач зможе знову увійти після активації акаунту.'
            : 'Користувач не зможе увійти або продовжити роботу в системі.'
        }
        loading={
          actionLoading === 'activate' || actionLoading === 'deactivate'
        }
        onCancel={() => {
          if (!isActionBusy) {
            setActivationConfirm(null);
          }
        }}
        onConfirm={() => void confirmActivationChange()}
        title={
          activationConfirm === 'activate'
            ? 'Активувати користувача?'
            : 'Деактивувати користувача?'
        }
        visible={activationConfirm !== null}
      />

      <ConfirmModal
        confirmLabel="Змінити роль"
        description={
          pendingRole
            ? `Роль користувача буде змінено на «${adminUserRoleLabels[pendingRole]}».`
            : ''
        }
        loading={actionLoading === 'update_role'}
        onCancel={() => {
          if (!isActionBusy) {
            setPendingRole(null);
          }
        }}
        onConfirm={() => void confirmRoleChange()}
        title="Змінити роль користувача?"
        visible={pendingRole !== null}
      />

      <ConfirmModal
        destructive
        confirmLabel="Відкликати"
        description={
          sessionConfirm?.type === 'all'
            ? 'Усі активні сесії працівника буде завершено.'
            : 'Цю сесію працівника буде завершено.'
        }
        loading={isSessionsCommandBusy}
        onCancel={() => {
          if (!isSessionsCommandBusy) {
            setSessionConfirm(null);
          }
        }}
        onConfirm={() => void confirmSessionRevoke()}
        title={
          sessionConfirm?.type === 'all'
            ? 'Відкликати всі сесії?'
            : 'Відкликати сесію?'
        }
        visible={sessionConfirm !== null}
      />
    </>
  );
}

function AdminUserDetailHeader({
  onBack,
  onOpenActions,
  showActions,
}: {
  onBack(): void;
  onOpenActions(): void;
  showActions: boolean;
}) {
  return (
    <View style={styles.header}>
      <Pressable
        accessibilityLabel="Повернутися до списку людей"
        accessibilityRole="button"
        hitSlop={6}
        onPress={onBack}
        style={({ pressed }) => [
          styles.headerButton,
          pressed && styles.pressed,
        ]}
      >
        <Text style={styles.backIcon}>‹</Text>
      </Pressable>
      <Text maxFontSizeMultiplier={1.15} style={styles.headerTitle}>
        Люди
      </Text>
      {showActions ? (
        <Pressable
          accessibilityLabel="Додаткові дії"
          accessibilityRole="button"
          hitSlop={6}
          onPress={onOpenActions}
          style={({ pressed }) => [
            styles.headerButton,
            pressed && styles.pressed,
          ]}
        >
          <SymbolView
            fallback={<Text style={styles.headerIconFallback}>…</Text>}
            name={{
              ios: 'ellipsis',
              android: 'more_horiz',
              web: 'more_horiz',
            }}
            size={22}
            tintColor={colors.primary}
          />
        </Pressable>
      ) : (
        <View style={styles.headerButtonPlaceholder} />
      )}
    </View>
  );
}

function AdminUserProfileCard({ user }: { user: AdminUserDetail }) {
  return (
    <View style={styles.profileCard}>
      <View style={styles.profileSummaryRow}>
        <AdminUserAvatar
          fullName={user.fullName}
          size="large"
          url={user.avatarUrl}
        />
        <View style={styles.profileSummaryCopy}>
          <Text
            maxFontSizeMultiplier={1.15}
            numberOfLines={2}
            style={styles.profileName}
          >
            {user.fullName}
          </Text>
          <AdminUserStatusPill status={user.status} />
          <Text maxFontSizeMultiplier={1.15} style={styles.profileRole}>
            {adminUserRoleLabels[user.role]}
          </Text>
          <Text maxFontSizeMultiplier={1.15} style={styles.profileContact}>
            {formatAdminUserPhone(user.phone) ?? 'Телефон не вказано'}
          </Text>
          {user.email ? (
            <Text maxFontSizeMultiplier={1.15} style={styles.profileContact}>
              {user.email}
            </Text>
          ) : null}
        </View>
      </View>

      <View style={styles.statusSection}>
        <StatusRow
          isFirst
          label="Статус акаунту"
          tone={getAccountStatusTone(user.accountStatus)}
          value={adminUserAccountStatusLabels[user.accountStatus]}
        />
        <StatusRow
          label="Статус у системі"
          tone={getSystemStatusTone(user.systemStatus)}
          value={formatSystemStatusValue(user.systemStatus, user.activeShift)}
        />
        {user.role === 'driver' ? (
          <StatusRow
            label="Борт на зміні"
            tone={user.activeShift ? 'success' : 'muted'}
            value={formatShiftVehicleValue(user.activeShift)}
          />
        ) : null}
      </View>
    </View>
  );
}

function AdminUserAvatar({
  fullName,
  size,
  url,
}: {
  fullName: string;
  size: 'large' | 'small';
  url: string | null;
}) {
  const [hasImageError, setHasImageError] = useState(false);
  const imageUrl = url && !hasImageError ? url : null;

  return (
    <View style={[styles.avatar, size === 'large' && styles.avatarLarge]}>
      {imageUrl ? (
        <Image
          accessibilityIgnoresInvertColors
          onError={() => setHasImageError(true)}
          source={{ uri: imageUrl }}
          style={styles.avatarImage}
        />
      ) : (
        <Text
          maxFontSizeMultiplier={1.1}
          style={[
            styles.avatarInitials,
            size === 'large' && styles.avatarInitialsLarge,
          ]}
        >
          {getAdminUserInitials(fullName)}
        </Text>
      )}
    </View>
  );
}

function AdminUserStatusPill({ status }: { status: AdminUserDisplayStatus }) {
  const tone = getDisplayStatusTone(status);

  return (
    <View
      style={[
        styles.statusPill,
        tone === 'danger' && styles.statusPillDanger,
        tone === 'muted' && styles.statusPillMuted,
        tone === 'success' && styles.statusPillSuccess,
      ]}
    >
      <Text
        style={[
          styles.statusPillText,
          tone === 'danger' && styles.statusPillDangerText,
          tone === 'muted' && styles.statusPillMutedText,
          tone === 'success' && styles.statusPillSuccessText,
        ]}
      >
        {adminUserStatusLabels[status]}
      </Text>
    </View>
  );
}

function StatusRow({
  isFirst = false,
  label,
  tone,
  value,
}: {
  isFirst?: boolean;
  label: string;
  tone: 'danger' | 'muted' | 'success' | 'warning';
  value: string;
}) {
  return (
    <View style={[styles.statusRow, !isFirst && styles.rowDivider]}>
      <Text maxFontSizeMultiplier={1.15} style={styles.statusLabel}>
        {label}
      </Text>
      <Text
        maxFontSizeMultiplier={1.15}
        style={[
          styles.statusValue,
          tone === 'danger' && styles.statusDanger,
          tone === 'muted' && styles.statusMuted,
          tone === 'success' && styles.statusSuccess,
          tone === 'warning' && styles.statusWarning,
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

function AdminUserActionsCard({
  actionLoading,
  canActivate,
  canChangeRole,
  canDeactivate,
  canResetPassword,
  isInactive,
  onActivate,
  onChangeRole,
  onDeactivate,
  onResetPassword,
}: {
  actionLoading: string | null;
  canActivate: boolean;
  canChangeRole: boolean;
  canDeactivate: boolean;
  canResetPassword: boolean;
  isInactive: boolean;
  onActivate(): void;
  onChangeRole(): void;
  onDeactivate(): void;
  onResetPassword(): void;
}) {
  const isBusy = actionLoading !== null;

  return (
    <View style={styles.card}>
      {canResetPassword ? (
        <AdminUserActionRow
          accessibilityLabel="Скинути пароль"
          disabled={isBusy}
          iconFallback="↻"
          iconName={{ ios: 'key', android: 'vpn_key', web: 'vpn_key' }}
          isFirst
          label="Скинути пароль"
          loading={actionLoading === 'reset_password'}
          onPress={onResetPassword}
        />
      ) : null}
      {canChangeRole ? (
        <AdminUserActionRow
          accessibilityLabel="Змінити роль"
          disabled={isBusy}
          iconFallback="⇄"
          iconName={{
            ios: 'person.badge.key',
            android: 'manage_accounts',
            web: 'manage_accounts',
          }}
          isFirst={!canResetPassword}
          label="Змінити роль"
          loading={actionLoading === 'update_role'}
          onPress={onChangeRole}
        />
      ) : null}
      {canActivate || canDeactivate ? (
        <AdminUserActionRow
          accessibilityLabel={
            isInactive ? 'Активувати користувача' : 'Деактивувати користувача'
          }
          destructive={!isInactive}
          disabled={isBusy}
          iconFallback={isInactive ? '✓' : '!'}
          iconName={
            isInactive
              ? { ios: 'checkmark.circle', android: 'check_circle', web: 'check_circle' }
              : { ios: 'nosign', android: 'block', web: 'block' }
          }
          isFirst={!canResetPassword && !canChangeRole}
          label={
            isInactive ? 'Активувати користувача' : 'Деактивувати користувача'
          }
          loading={
            actionLoading === 'activate' || actionLoading === 'deactivate'
          }
          onPress={isInactive ? onActivate : onDeactivate}
        />
      ) : null}
    </View>
  );
}

function AdminUserActionRow({
  accessibilityLabel,
  destructive = false,
  disabled,
  iconFallback,
  iconName,
  isFirst = false,
  label,
  loading,
  onPress,
}: {
  accessibilityLabel: string;
  destructive?: boolean;
  disabled: boolean;
  iconFallback: string;
  iconName: React.ComponentProps<typeof SymbolView>['name'];
  isFirst?: boolean;
  label: string;
  loading: boolean;
  onPress(): void;
}) {
  const tintColor = destructive ? colors.danger : colors.primary;

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionRow,
        !isFirst && styles.rowDivider,
        pressed && !disabled && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <View
        style={[
          styles.actionIcon,
          destructive ? styles.actionIconDanger : styles.actionIconPrimary,
        ]}
      >
        {loading ? (
          <ActivityIndicator color={tintColor} size="small" />
        ) : (
          <SymbolView
            fallback={<Text style={[styles.actionFallback, { color: tintColor }]}>{iconFallback}</Text>}
            name={iconName}
            size={21}
            tintColor={tintColor}
          />
        )}
      </View>
      <Text
        maxFontSizeMultiplier={1.15}
        style={[styles.actionLabel, destructive && styles.actionLabelDanger]}
      >
        {label}
      </Text>
      <Text style={[styles.chevron, destructive && styles.chevronDanger]}>
        ›
      </Text>
    </Pressable>
  );
}

function AdminUserSectionHeader({
  actionLabel,
  count,
  onAction,
  title,
}: {
  actionLabel?: string;
  count?: number;
  onAction?: () => void;
  title: string;
}) {
  return (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {actionLabel && onAction ? (
        <Pressable
          accessibilityLabel={`Переглянути всю історію: ${title}`}
          accessibilityRole="button"
          hitSlop={6}
          onPress={onAction}
          style={({ pressed }) => [
            styles.sectionAction,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.sectionActionText}>{actionLabel}</Text>
          <Text style={styles.sectionActionChevron}>›</Text>
        </Pressable>
      ) : typeof count === 'number' ? (
        <Text style={styles.sectionCounter}>{formatActivityCount(count)}</Text>
      ) : null}
    </View>
  );
}

function AdminUserSessionsCard({
  error,
  isCommandBusy,
  isRefreshing,
  onRefresh,
  onRevokeAll,
  onRevokeOne,
  sessions,
  status,
}: {
  error: Error | null;
  isCommandBusy: boolean;
  isRefreshing: boolean;
  onRefresh(): void;
  onRevokeAll(): void;
  onRevokeOne(sessionId: string): void;
  sessions: readonly AdminUserSession[];
  status: 'error' | 'idle' | 'loading' | 'refreshing' | 'success';
}) {
  const activeSessions = sessions.filter((session) => session.status === 'active');

  if (status === 'loading' && sessions.length === 0) {
    return (
      <View style={styles.card}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (status === 'error' && sessions.length === 0) {
    return (
      <AdminUserStateCard actionLabel="Оновити" onAction={onRefresh} title="Не вдалося завантажити сесії">
        <Text style={styles.stateDescription}>
          Перевірте підключення і повторіть спробу.
        </Text>
      </AdminUserStateCard>
    );
  }

  return (
    <View style={styles.card}>
      {sessions.length === 0 ? (
        <Text style={styles.emptySessionsText}>Активних сесій немає.</Text>
      ) : (
        sessions.map((session, index) => (
          <View
            key={session.id}
            style={[styles.sessionRow, index > 0 && styles.rowDivider]}
          >
            <View style={styles.sessionCopy}>
              <Text style={styles.sessionDevice}>{session.deviceLabel}</Text>
              <Text style={styles.sessionMeta}>
                Остання активність: {session.lastUsedAtLabel}
              </Text>
              <Text style={styles.sessionMeta}>
                Дійсна до: {session.expiresAtLabel}
              </Text>
            </View>
            {session.status === 'active' ? (
              <Pressable
                accessibilityLabel="Відкликати сесію"
                accessibilityRole="button"
                disabled={isCommandBusy}
                onPress={() => onRevokeOne(session.id)}
                style={({ pressed }) => [
                  styles.revokeSessionButton,
                  pressed && !isCommandBusy && styles.pressed,
                  isCommandBusy && styles.disabled,
                ]}
              >
                <Text style={styles.revokeSessionText}>Відкликати</Text>
              </Pressable>
            ) : (
              <Text style={styles.sessionStatus}>{session.status === 'revoked' ? 'Відкликано' : 'Спливла'}</Text>
            )}
          </View>
        ))
      )}

      {error ? (
        <Text accessibilityRole="alert" style={styles.sessionErrorText}>
          Не вдалося оновити список сесій.
        </Text>
      ) : null}

      {activeSessions.length > 0 ? (
        <Pressable
          accessibilityLabel="Відкликати всі сесії"
          accessibilityRole="button"
          disabled={isRefreshing || isCommandBusy}
          onPress={onRevokeAll}
          style={({ pressed }) => [
            styles.revokeAllButton,
            pressed && !isRefreshing && !isCommandBusy && styles.pressed,
            (isRefreshing || isCommandBusy) && styles.disabled,
          ]}
        >
          <Text style={styles.revokeAllText}>Відкликати всі сесії</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function ChangeUserRoleSheet({
  actionError,
  currentRole,
  loading,
  onClosed,
  onClose,
  onSelectRole,
  visible,
}: {
  actionError: string | null;
  currentRole: AdminWorkerRole | undefined;
  loading: boolean;
  onClosed(): void;
  visible: boolean;
  onClose(): void;
  onSelectRole(role: AdminWorkerRole): void;
}) {
  return (
    <AdminOptionSheet
      actionError={actionError}
      description="Оберіть нову роль працівника. Роль адміністратора недоступна для цього екрана."
      loading={loading}
      onClose={onClose}
      onClosed={onClosed}
      onSelect={onSelectRole}
      options={roleOptions}
      title="Змінити роль"
      value={currentRole}
      visible={visible}
    />
  );
}

function ResetPasswordResultModal({
  copyStatus,
  onClose,
  onCopy,
  temporaryPassword,
}: {
  copyStatus: PasswordCopyStatus;
  temporaryPassword: string | null;
  onClose(): void;
  onCopy(): void;
}) {
  return (
    <DriverModal
      dismissible={temporaryPassword !== null}
      footer={
        temporaryPassword ? (
          <View style={styles.passwordFooter}>
            <ActionButton onPress={onClose}>Готово</ActionButton>
          </View>
        ) : null
      }
      onClose={onClose}
      title="Тимчасовий пароль створено"
      visible={temporaryPassword !== null}
    >
      <Text style={styles.modalDescription}>
        Пароль буде показано лише один раз. Передайте його користувачу
        безпечним способом.
      </Text>
      <View style={styles.passwordBox}>
        <Text selectable style={styles.passwordText}>
          {temporaryPassword}
        </Text>
      </View>
      <Pressable
        accessibilityLabel="Скопіювати тимчасовий пароль"
        accessibilityRole="button"
        onPress={onCopy}
        style={({ pressed }) => [
          styles.copyButton,
          pressed && styles.pressed,
        ]}
      >
        <Text style={styles.copyButtonText}>
          {copyStatus === 'copied' ? 'Пароль скопійовано' : 'Скопіювати пароль'}
        </Text>
      </Pressable>
      {copyStatus === 'failed' ? (
        <Text accessibilityRole="alert" style={styles.copyFeedbackText}>
          Не вдалося скопіювати пароль
        </Text>
      ) : null}
    </DriverModal>
  );
}

function AdminUserMenuRow({
  accessibilityLabel,
  iconFallback,
  iconName,
  label,
  onPress,
}: {
  accessibilityLabel: string;
  iconFallback: string;
  iconName: React.ComponentProps<typeof SymbolView>['name'];
  label: string;
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.menuRow, pressed && styles.pressed]}
    >
      <SymbolView
        fallback={<Text style={styles.menuFallback}>{iconFallback}</Text>}
        name={iconName}
        size={20}
        tintColor={colors.primary}
      />
      <Text style={styles.menuLabel}>{label}</Text>
    </Pressable>
  );
}

function AdminUserStateCard({
  actionLabel,
  children,
  onAction,
  title,
}: {
  actionLabel?: string;
  children: React.ReactNode;
  onAction?: () => void;
  title: string;
}) {
  return (
    <View style={styles.stateCard}>
      <Text maxFontSizeMultiplier={1.15} style={styles.stateTitle}>
        {title}
      </Text>
      <View style={styles.stateBody}>{children}</View>
      {actionLabel && onAction ? (
        <Pressable
          accessibilityRole="button"
          onPress={onAction}
          style={({ pressed }) => [
            styles.stateAction,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.stateActionText}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const formatShiftVehicleValue = (shift: AdminUserDetail['activeShift']) => {
  if (!shift) {
    return 'Не на зміні';
  }

  return `${shift.vehicle.name} · ${shift.vehicle.registrationNumber}`;
};

const formatShiftValue = (shift: AdminUserDetail['activeShift']) => {
  if (!shift) {
    return 'Не на зміні';
  }

  const startedAt = new Date(shift.startedAt).toLocaleTimeString('uk-UA', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Kyiv',
  });

  return `Зміна №${shift.number} (з ${startedAt})`;
};

const formatSystemStatusValue = (
  status: AdminUserSystemStatus,
  shift: AdminUserDetail['activeShift'],
) => {
  const statusLabel = adminUserSystemStatusLabels[status];

  return shift ? `${statusLabel} · ${formatShiftValue(shift)}` : statusLabel;
};

const getDisplayStatusTone = (
  status: AdminUserDisplayStatus,
): 'danger' | 'muted' | 'success' => {
  if (status === 'inactive' || status === 'offline') {
    return 'muted';
  }

  if (status === 'password_change_required') {
    return 'danger';
  }

  return 'success';
};

const getAccountStatusTone = (
  status: AdminUserAccountStatus,
): 'danger' | 'muted' | 'success' | 'warning' => {
  if (status === 'inactive') {
    return 'danger';
  }

  if (status === 'password_change_required') {
    return 'warning';
  }

  return 'success';
};

const getSystemStatusTone = (
  status: AdminUserSystemStatus,
): 'danger' | 'muted' | 'success' | 'warning' =>
  status === 'offline' ? 'muted' : 'success';

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  header: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerButton: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 16,
    backgroundColor: colors.surface,
    ...shadows.card,
  },
  headerButtonPlaceholder: {
    width: 42,
    height: 42,
  },
  backIcon: {
    color: colors.primary,
    fontSize: 31,
    fontWeight: '600',
    lineHeight: 34,
    marginTop: -2,
  },
  headerIconFallback: {
    color: colors.primary,
    fontSize: 20,
    fontWeight: '800',
  },
  headerTitle: {
    color: colors.primary,
    fontSize: 22,
    fontWeight: '800',
    lineHeight: 26,
  },
  profileCard: {
    marginTop: 16,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 24,
    backgroundColor: colors.surface,
    padding: 18,
    ...shadows.card,
  },
  profileSummaryRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
  },
  profileSummaryCopy: {
    flex: 1,
    minWidth: 0,
    paddingTop: 1,
  },
  avatar: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 99,
    backgroundColor: colors.primarySoft,
  },
  avatarLarge: {
    width: 78,
    height: 78,
  },
  avatarImage: {
    width: '100%',
    height: '100%',
  },
  avatarInitials: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '800',
  },
  avatarInitialsLarge: {
    fontSize: 24,
  },
  profileName: {
    color: colors.text,
    fontSize: 20,
    fontWeight: '800',
    lineHeight: 24,
  },
  statusPill: {
    alignSelf: 'flex-start',
    minHeight: 25,
    justifyContent: 'center',
    marginTop: 5,
    borderRadius: 99,
    paddingHorizontal: 10,
  },
  statusPillSuccess: { backgroundColor: colors.successSoft },
  statusPillDanger: { backgroundColor: colors.dangerSoft },
  statusPillMuted: { backgroundColor: colors.surfaceMuted },
  statusPillText: {
    fontSize: 11,
    fontWeight: '800',
  },
  statusPillSuccessText: { color: colors.successStrong },
  statusPillDangerText: { color: colors.danger },
  statusPillMutedText: { color: colors.textMuted },
  profileRole: {
    marginTop: 7,
    color: colors.primaryText,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 18,
  },
  profileContact: {
    marginTop: 2,
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 17,
  },
  statusSection: {
    alignSelf: 'stretch',
    marginTop: 16,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 18,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 14,
  },
  statusRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
  },
  statusLabel: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 17,
  },
  statusValue: {
    flex: 1.1,
    color: colors.text,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 17,
    textAlign: 'right',
  },
  statusSuccess: { color: colors.successStrong },
  statusDanger: { color: colors.danger },
  statusWarning: { color: colors.warningAccent },
  statusMuted: { color: colors.textMuted },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  sectionTitle: {
    marginTop: 22,
    marginBottom: 10,
    color: colors.primary,
    fontSize: 17,
    fontWeight: '800',
    lineHeight: 21,
  },
  sectionCounter: {
    marginTop: 22,
    marginBottom: 10,
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  sectionAction: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 3,
    marginBottom: 10,
    marginTop: 22,
  },
  sectionActionChevron: {
    color: colors.info,
    fontSize: 22,
    fontWeight: '500',
    lineHeight: 22,
  },
  sectionActionText: {
    color: colors.info,
    fontSize: 13,
    fontWeight: '800',
  },
  card: {
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 20,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    ...shadows.card,
  },
  emptySessionsText: {
    color: colors.textSecondary,
    fontSize: 13,
    paddingVertical: 14,
    textAlign: 'center',
  },
  sessionRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
    paddingVertical: 12,
  },
  sessionCopy: { flex: 1, minWidth: 0 },
  sessionDevice: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '800',
  },
  sessionMeta: {
    color: colors.textSecondary,
    fontSize: 11,
    lineHeight: 15,
    marginTop: 2,
  },
  sessionStatus: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '700',
  },
  revokeSessionButton: {
    borderColor: colors.dangerBorder,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  revokeSessionText: {
    color: colors.danger,
    fontSize: 10,
    fontWeight: '800',
  },
  revokeAllButton: {
    alignItems: 'center',
    borderColor: colors.dangerBorder,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  revokeAllText: {
    color: colors.danger,
    fontSize: 12,
    fontWeight: '800',
  },
  sessionErrorText: {
    color: colors.danger,
    fontSize: 11,
    marginBottom: 8,
    marginTop: 8,
  },
  actionRow: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 10,
  },
  actionIcon: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 13,
  },
  actionIconPrimary: { backgroundColor: colors.primarySoft },
  actionIconDanger: { backgroundColor: colors.dangerSoft },
  actionFallback: {
    fontSize: 16,
    fontWeight: '800',
  },
  actionLabel: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 19,
  },
  actionLabelDanger: {
    color: colors.danger,
  },
  chevron: {
    color: colors.textSecondary,
    fontSize: 23,
    fontWeight: '400',
    lineHeight: 23,
  },
  chevronDanger: {
    color: colors.danger,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  actionErrorCard: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: 16,
    backgroundColor: colors.dangerSurface,
    padding: 12,
  },
  actionErrorText: {
    color: colors.dangerStrong,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  menuRow: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 16,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 14,
  },
  menuFallback: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: '800',
  },
  menuLabel: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  modalDescription: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
  },
  modalErrorCard: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: 16,
    backgroundColor: colors.dangerSurface,
    padding: 12,
  },
  roleRow: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 16,
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
  },
  roleRowSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySofter,
  },
  roleLabel: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  roleMark: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: '800',
  },
  passwordBox: {
    alignItems: 'center',
    marginTop: 14,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 16,
    backgroundColor: colors.surfaceMuted,
    padding: 14,
  },
  passwordText: {
    color: colors.primary,
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  copyButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    marginTop: 12,
    borderWidth: 1,
    borderColor: colors.borderInteractive,
    borderRadius: 14,
    backgroundColor: colors.surface,
  },
  copyButtonText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '800',
  },
  copyFeedbackText: {
    marginTop: 8,
    color: colors.danger,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  passwordFooter: {
    gap: 10,
  },
  stateCard: {
    alignItems: 'center',
    marginTop: 18,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 18,
    backgroundColor: colors.surface,
    padding: 18,
    ...shadows.card,
  },
  stateTitle: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
    textAlign: 'center',
  },
  stateBody: { marginTop: 9 },
  stateDescription: {
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
  stateAction: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: colors.borderInteractive,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  stateActionText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '800',
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.99 }],
  },
  disabled: {
    opacity: 0.5,
  },
});
