import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import type { BreakdownReason } from '@project-fleet/shared';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  BackHandler,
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
import { ReasonPickerModal } from '@/features/driver/components/ReasonPickerModal';
import {
  breakdownReasonOptions,
  formatStoredBreakdownDescription,
  getBreakdownRequestComment,
  getBreakdownReasonLabel,
} from '@/features/fleet/breakdownReasons';

import {
  AdminOptionSheet,
  type AdminOptionSheetOption,
} from './AdminOptionSheet';
import {
  getVehicleActiveShiftLabel,
  getVehicleServiceClassLabel,
  getVehicleStatusLabel,
} from './AdminVehicleCard';
import {
  canUseAdminVehiclesCapability,
  type AdminVehiclesService,
  type VehicleDto,
  type VehicleLifecycleHistoryItem,
  type VehicleMaintenanceHistoryItem,
  type VehicleShiftHistoryItem,
  type VehicleStatus,
} from './adminVehiclesModel';
import { useAdminVehicleDetail } from './useAdminVehicleDetail';

interface AdminVehicleDetailScreenProps {
  bottomPadding: number;
  service: AdminVehiclesService;
  vehicleId: string;
  onBack(): void;
  onEditVehicle(vehicleId: string): void;
  onOpenAssignedDriver(userId: string): void;
  onVehicleDeleted(): void;
  onVehicleMutated(): void;
  reloadKey?: number;
}

type DetailTone = 'danger' | 'info' | 'muted' | 'success' | 'warning';
type TechnicalVehicleStatus = Extract<VehicleStatus, 'available' | 'maintenance'>;
type AssignedDriverAction = 'open_profile' | 'unassign';

const technicalStatusOptions: readonly AdminOptionSheetOption<TechnicalVehicleStatus>[] =
  [
    { label: 'Справний', value: 'available' },
    { label: 'На ремонті', value: 'maintenance' },
  ];

const isTechnicalStatusSelectable = (
  status: VehicleStatus,
): status is TechnicalVehicleStatus =>
  status === 'available' || status === 'maintenance';

const getTechnicalStatusLabel = (status: TechnicalVehicleStatus) =>
  status === 'maintenance' ? 'На ремонті' : 'Справний';

const statusTone: Record<
  VehicleStatus,
  {
    backgroundColor: string;
    color: string;
    dotColor: string;
    tone: DetailTone;
  }
> = {
  available: {
    backgroundColor: colors.successSoft,
    color: colors.successStrong,
    dotColor: colors.successStrong,
    tone: 'success',
  },
  inactive: {
    backgroundColor: colors.disabled,
    color: colors.textSecondary,
    dotColor: colors.textSecondary,
    tone: 'muted',
  },
  in_use: {
    backgroundColor: colors.infoSoft,
    color: colors.info,
    dotColor: colors.info,
    tone: 'info',
  },
  maintenance: {
    backgroundColor: colors.dangerSoft,
    color: colors.danger,
    dotColor: colors.danger,
    tone: 'danger',
  },
};

export function AdminVehicleDetailScreen({
  bottomPadding,
  onBack,
  onEditVehicle,
  onOpenAssignedDriver,
  onVehicleDeleted,
  onVehicleMutated,
  reloadKey = 0,
  service,
  vehicleId,
}: AdminVehicleDetailScreenProps) {
  const {
    actionError,
    actionLoading,
    activateVehicle,
    clearActionError,
    deactivateVehicle,
    deleteVehicle,
    lifecycleHistory,
    maintenanceHistory,
    refresh,
    shiftHistory,
    showActionError,
    startMaintenance,
    unassignDriver,
    status,
    updateTechnicalStatus,
    vehicle,
  } = useAdminVehicleDetail(vehicleId, service, reloadKey);
  const [actionsVisible, setActionsVisible] = useState(false);
  const [deactivateConfirmVisible, setDeactivateConfirmVisible] = useState(false);
  const [deleteAfterActionsClose, setDeleteAfterActionsClose] = useState(false);
  const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);
  const [driverActionAfterSheetClose, setDriverActionAfterSheetClose] =
    useState<AssignedDriverAction | null>(null);
  const [driverActionsVisible, setDriverActionsVisible] = useState(false);
  const [editAfterActionsClose, setEditAfterActionsClose] = useState(false);
  const [pendingTechnicalStatus, setPendingTechnicalStatus] =
    useState<TechnicalVehicleStatus | null>(null);
  const [maintenanceComment, setMaintenanceComment] = useState('');
  const [maintenanceConfirmAfterQuestionnaireClose, setMaintenanceConfirmAfterQuestionnaireClose] =
    useState(false);
  const [maintenanceConfirmVisible, setMaintenanceConfirmVisible] = useState(false);
  const [maintenanceQuestionnaireVisible, setMaintenanceQuestionnaireVisible] =
    useState(false);
  const [maintenanceReason, setMaintenanceReason] =
    useState<BreakdownReason | null>(null);
  const [returnConfirmVisible, setReturnConfirmVisible] = useState(false);
  const [unassignConfirmVisible, setUnassignConfirmVisible] = useState(false);
  const [technicalStatusAfterSheetClose, setTechnicalStatusAfterSheetClose] =
    useState<TechnicalVehicleStatus | null>(null);
  const [technicalStatusSheetVisible, setTechnicalStatusSheetVisible] =
    useState(false);

  const isActionBusy = actionLoading !== null;
  const isInitialLoading = status === 'loading' && !vehicle;
  const isRefreshing = status === 'refreshing';
  const canEdit = canUseAdminVehiclesCapability(service, 'edit');
  const canManageAssignments = canUseAdminVehiclesCapability(
    service,
    'assign_driver',
  );
  const canManageLifecycle = canUseAdminVehiclesCapability(service, 'lifecycle');
  const canManageMaintenance = canUseAdminVehiclesCapability(
    service,
    'maintenance',
  );
  const canDeactivate = Boolean(
    canManageLifecycle &&
      vehicle &&
      vehicle.isActive &&
      vehicle.status !== 'inactive' &&
      !vehicle.activeShift,
  );
  const canReturnToWork = Boolean(
    canManageLifecycle &&
      vehicle &&
      (!vehicle.isActive || vehicle.status === 'inactive'),
  );
  const canDelete = Boolean(
    canManageLifecycle &&
      vehicle &&
      !vehicle.isActive &&
      vehicle.status === 'inactive' &&
      !vehicle.activeShift,
  );
  const canUnassignDriver = Boolean(
    canManageAssignments && vehicle?.assignedDriver && !vehicle.activeShift,
  );
  const confirmDeactivate = async () => {
    const result = await deactivateVehicle();
    if (!result) {
      return;
    }

    onVehicleMutated();
    setDeactivateConfirmVisible(false);
  };

  const confirmReturnToWork = async () => {
    const result = await activateVehicle();
    if (!result) {
      return;
    }

    onVehicleMutated();
    setReturnConfirmVisible(false);
  };

  const confirmDelete = async () => {
    const result = await deleteVehicle();
    if (!result) {
      return;
    }

    onVehicleDeleted();
    setDeleteConfirmVisible(false);
    onBack();
  };

  const confirmUnassignDriver = async () => {
    const result = await unassignDriver();
    if (!result) {
      return;
    }

    onVehicleMutated();
    setUnassignConfirmVisible(false);
  };

  const openTechnicalStatusSheet = () => {
    if (!vehicle || !canManageMaintenance) {
      return;
    }

    clearActionError();

    if (vehicle.activeShift || vehicle.status === 'in_use') {
      showActionError(
        'Неможливо змінити технічний стан, поки триває активна зміна.',
      );
      return;
    }

    if (!vehicle.isActive || vehicle.status === 'inactive') {
      showActionError('Спочатку поверніть борт у роботу.');
      return;
    }

    setTechnicalStatusSheetVisible(true);
  };

  const resetMaintenanceFlow = () => {
    setMaintenanceComment('');
    setMaintenanceConfirmAfterQuestionnaireClose(false);
    setMaintenanceConfirmVisible(false);
    setMaintenanceQuestionnaireVisible(false);
    setMaintenanceReason(null);
  };

  const finishTechnicalStatusSheetClose = () => {
    if (!technicalStatusAfterSheetClose) {
      return;
    }

    const nextStatus = technicalStatusAfterSheetClose;
    setTechnicalStatusAfterSheetClose(null);

    if (vehicle?.status === nextStatus) {
      return;
    }

    if (nextStatus === 'maintenance') {
      setMaintenanceQuestionnaireVisible(true);
      return;
    }

    setPendingTechnicalStatus(nextStatus);
  };

  const continueMaintenanceQuestionnaire = () => {
    if (!maintenanceReason) {
      showActionError('Оберіть причину несправності.');
      return;
    }

    if (maintenanceReason === 'other' && !maintenanceComment.trim()) {
      showActionError('Коротко опишіть іншу причину несправності.');
      return;
    }

    clearActionError();
    setMaintenanceConfirmAfterQuestionnaireClose(true);
    setMaintenanceQuestionnaireVisible(false);
  };

  const finishMaintenanceQuestionnaireClose = () => {
    if (!maintenanceConfirmAfterQuestionnaireClose) {
      return;
    }

    setMaintenanceConfirmAfterQuestionnaireClose(false);
    setMaintenanceConfirmVisible(true);
  };

  const confirmMaintenance = async () => {
    if (!maintenanceReason) {
      return;
    }

    const requestComment = getBreakdownRequestComment(
      maintenanceReason,
      maintenanceComment,
    );
    const result = await startMaintenance({
      comment: requestComment,
      reason: maintenanceReason,
    });
    if (result.kind === 'success') {
      onVehicleMutated();
      resetMaintenanceFlow();
      return;
    }

    if (result.kind === 'version_conflict') {
      resetMaintenanceFlow();
    }
  };

  const confirmTechnicalStatusChange = async () => {
    if (!pendingTechnicalStatus) {
      return;
    }

    const result = await updateTechnicalStatus(pendingTechnicalStatus);
    if (!result) {
      return;
    }

    onVehicleMutated();
    setPendingTechnicalStatus(null);
  };

  const openDeleteFromActions = () => {
    setDeleteAfterActionsClose(true);
    setActionsVisible(false);
  };

  const openEditFromActions = () => {
    setEditAfterActionsClose(true);
    setActionsVisible(false);
  };

  const openAssignedDriverActions = () => {
    if (!vehicle?.assignedDriver) {
      return;
    }

    clearActionError();
    setDriverActionsVisible(true);
  };

  const selectAssignedDriverAction = (action: AssignedDriverAction) => {
    if (action === 'unassign' && !canUnassignDriver) {
      return;
    }

    setDriverActionAfterSheetClose(action);
    setDriverActionsVisible(false);
  };

  const finishActionsClose = () => {
    if (editAfterActionsClose) {
      setEditAfterActionsClose(false);

      if (vehicle) {
        onEditVehicle(vehicle.id);
      }
      return;
    }

    if (deleteAfterActionsClose) {
      setDeleteAfterActionsClose(false);
      setDeleteConfirmVisible(true);
      return;
    }

  };

  const finishDriverActionsClose = () => {
    const action = driverActionAfterSheetClose;
    setDriverActionAfterSheetClose(null);

    if (action === 'open_profile') {
      const assignedDriverId = vehicle?.assignedDriver?.id.trim() ?? '';
      if (assignedDriverId) {
        onOpenAssignedDriver(assignedDriverId);
      }
      return;
    }

    if (action === 'unassign') {
      setUnassignConfirmVisible(true);
    }
  };

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isActionBusy) {
        return true;
      }

      if (maintenanceConfirmVisible || maintenanceQuestionnaireVisible) {
        clearActionError();
        resetMaintenanceFlow();
        return true;
      }

      if (technicalStatusSheetVisible) {
        setTechnicalStatusAfterSheetClose(null);
        setTechnicalStatusSheetVisible(false);
        return true;
      }

      if (pendingTechnicalStatus) {
        setPendingTechnicalStatus(null);
        return true;
      }

      if (unassignConfirmVisible) {
        setUnassignConfirmVisible(false);
        return true;
      }

      onBack();
      return true;
    });

    return () => subscription.remove();
  }, [
    clearActionError,
    isActionBusy,
    maintenanceConfirmVisible,
    maintenanceQuestionnaireVisible,
    onBack,
    pendingTechnicalStatus,
    technicalStatusSheetVisible,
    unassignConfirmVisible,
  ]);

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
            onRefresh={() => void refresh()}
            refreshing={isRefreshing}
            tintColor={colors.primary}
          />
        }
        showsVerticalScrollIndicator={false}
        style={styles.scroll}
      >
        <AdminVehicleDetailHeader
          onBack={onBack}
          onOpenActions={() => setActionsVisible(true)}
        />

        {isInitialLoading ? <VehicleDetailSkeleton /> : null}

        {status === 'error' ? (
          <VehicleStateCard
            actionLabel="Спробувати ще раз"
            onAction={() => void refresh()}
            title="Не вдалося завантажити борт"
          >
            <Text style={styles.stateDescription}>
              Перевірте підключення і повторіть спробу.
            </Text>
          </VehicleStateCard>
        ) : null}

        {status === 'not_found' ? (
          <VehicleStateCard
            actionLabel="Повернутися до списку"
            onAction={onBack}
            title="Борт не знайдено"
          >
            <Text style={styles.stateDescription}>
              Можливо, його було видалено або дані змінилися.
            </Text>
          </VehicleStateCard>
        ) : null}

        {vehicle && status !== 'error' && status !== 'not_found' ? (
          <>
            <VehicleHero vehicle={vehicle} />
            <VehicleInfoCard
              canChangeTechnicalStatus={canManageMaintenance}
              maintenanceIssue={getOpenMaintenanceIssue(maintenanceHistory)}
              onOpenAssignedDriverActions={openAssignedDriverActions}
              onOpenTechnicalStatus={openTechnicalStatusSheet}
              vehicle={vehicle}
            />

            <Text style={styles.sectionTitle}>Дії</Text>
            {canManageLifecycle ? (
              <VehicleActionsCard
                actionLoading={actionLoading}
                canDeactivate={canDeactivate}
                canDelete={canDelete}
                canReturnToWork={canReturnToWork}
                onDeactivate={() => {
                  clearActionError();
                  setDeactivateConfirmVisible(true);
                }}
                onDelete={() => {
                  clearActionError();
                  setDeleteConfirmVisible(true);
                }}
                onReturnToWork={() => {
                  clearActionError();
                  setReturnConfirmVisible(true);
                }}
              />
            ) : (
              <VehicleStateCard title="Команди недоступні">
                <Text style={styles.stateDescription}>
                  Розділ бортів відкрито в режимі перегляду.
                </Text>
              </VehicleStateCard>
            )}

            {actionError ? (
              <View accessibilityRole="alert" style={styles.actionErrorCard}>
                <Text style={styles.actionErrorText}>{actionError}</Text>
              </View>
            ) : null}

            <Text style={styles.sectionTitle}>Історія борта</Text>
            <VehicleHistoryCard
              lifecycleHistory={lifecycleHistory}
              maintenanceHistory={maintenanceHistory}
              shiftHistory={shiftHistory}
            />
          </>
        ) : null}
      </ScrollView>

      <DriverModal
        onClose={() => {
          if (!isActionBusy) {
            setActionsVisible(false);
          }
        }}
        onClosed={finishActionsClose}
        title="Додаткові дії"
        visible={actionsVisible}
      >
        {canEdit && vehicle ? (
          <VehicleMenuRow
            accessibilityLabel="Редагувати борт"
            iconFallback="✎"
            iconName={{ ios: 'pencil', android: 'edit', web: 'edit' }}
            label="Редагувати борт"
            onPress={openEditFromActions}
          />
        ) : null}
        {canDelete ? (
          <VehicleMenuRow
            accessibilityLabel="Видалити борт"
            destructive
            iconFallback="!"
            iconName={{ ios: 'trash', android: 'delete', web: 'delete' }}
            label="Видалити борт"
            onPress={openDeleteFromActions}
          />
        ) : !canEdit || !vehicle ? (
          <Text style={styles.menuEmptyText}>
            Доступних додаткових дій для поточного стану борта немає.
          </Text>
        ) : null}
      </DriverModal>

      <DriverModal
        onClose={() => {
          if (!isActionBusy) {
            setDriverActionsVisible(false);
          }
        }}
        onClosed={finishDriverActionsClose}
        title="Дії з водієм"
        visible={driverActionsVisible}
      >
        <VehicleMenuRow
          accessibilityLabel="Відкрити профіль водія"
          iconFallback="P"
          iconName={{ ios: 'person', android: 'person', web: 'person' }}
          label="Відкрити профіль водія"
          onPress={() => selectAssignedDriverAction('open_profile')}
        />
        <VehicleMenuRow
          accessibilityLabel="Зняти закріплення з борта"
          destructive
          disabled={!canUnassignDriver}
          iconFallback="−"
          iconName={{
            ios: 'person.badge.minus',
            android: 'person_remove',
            web: 'person_remove',
          }}
          label="Зняти закріплення з борта"
          onPress={() => selectAssignedDriverAction('unassign')}
        />
        {!canUnassignDriver ? (
          <Text style={styles.menuDisabledHint}>
            Зняти закріплення можна після завершення активної зміни.
          </Text>
        ) : null}
      </DriverModal>

      <AdminOptionSheet
        actionError={actionError}
        description="Оберіть технічний стан борта. Активна зміна та деактивація керуються окремими діями."
        loading={actionLoading === 'technical_status'}
        onClose={() => {
          if (!isActionBusy) {
            setTechnicalStatusAfterSheetClose(null);
            setTechnicalStatusSheetVisible(false);
          }
        }}
        onClosed={finishTechnicalStatusSheetClose}
        onSelect={(nextStatus) => {
          setTechnicalStatusAfterSheetClose(nextStatus);
          setTechnicalStatusSheetVisible(false);
        }}
        options={technicalStatusOptions}
        title="Змінити технічний стан"
        value={
          vehicle && isTechnicalStatusSelectable(vehicle.status)
            ? vehicle.status
            : undefined
        }
        visible={technicalStatusSheetVisible}
      />

      <ReasonPickerModal<BreakdownReason>
        comment={maintenanceComment}
        confirmLabel="Продовжити"
        description="Вкажіть причину несправності перед переведенням борта у ремонт."
        destructive
        loading={actionLoading === 'maintenance'}
        onCancel={() => {
          if (!isActionBusy) {
            clearActionError();
            resetMaintenanceFlow();
          }
        }}
        onChangeComment={setMaintenanceComment}
        onClosed={finishMaintenanceQuestionnaireClose}
        onConfirm={continueMaintenanceQuestionnaire}
        onSelect={(reason) => {
          clearActionError();
          setMaintenanceReason(reason);
          if (reason !== 'other') {
            setMaintenanceComment('');
          }
        }}
        options={breakdownReasonOptions}
        selectedReason={maintenanceReason}
        title="Що сталося з автомобілем?"
        visible={maintenanceQuestionnaireVisible}
      />

      <ConfirmModal
        destructive
        confirmLabel="Зняти закріплення"
        description={
          vehicle?.assignedDriver
            ? `${vehicle.assignedDriver.fullName} більше не буде закріплений за бортом. Це не видаляє водія та не змінює його обліковий запис.`
            : ''
        }
        loading={actionLoading === 'unassign_driver'}
        onCancel={() => {
          if (!isActionBusy) {
            setUnassignConfirmVisible(false);
          }
        }}
        onConfirm={() => void confirmUnassignDriver()}
        title="Зняти закріплення водія?"
        visible={unassignConfirmVisible}
      />

      <ConfirmModal
        destructive
        confirmLabel="Деактивувати"
        description={
          vehicle?.assignedDriver
            ? 'Борт буде виведено з роботи. Закріплений водій залишиться в картці борта.'
            : 'Борт буде виведено з роботи. Активної зміни на ньому немає.'
        }
        loading={actionLoading === 'deactivate'}
        onCancel={() => {
          if (!isActionBusy) {
            setDeactivateConfirmVisible(false);
          }
        }}
        onConfirm={() => void confirmDeactivate()}
        title="Деактивувати борт?"
        visible={deactivateConfirmVisible}
      />

      <ConfirmModal
        destructive
        confirmLabel="Перевести у ремонт"
        description={
          vehicle && maintenanceReason
            ? [
                `${vehicle.registrationNumber} стане недоступним для нових змін.`,
                `Причина: ${getBreakdownReasonLabel(maintenanceReason)}${
                  maintenanceComment.trim()
                    ? `\nОпис: ${maintenanceComment.trim()}`
                    : ''
                }`,
              ].join('\n\n')
            : ''
        }
        errorMessage={actionError}
        loading={actionLoading === 'maintenance'}
        onCancel={() => {
          if (!isActionBusy) {
            clearActionError();
            resetMaintenanceFlow();
          }
        }}
        onConfirm={() => void confirmMaintenance()}
        title="Перевести борт у ремонт?"
        visible={maintenanceConfirmVisible}
      />

      <ConfirmModal
        confirmLabel="Зберегти"
        description={
          pendingTechnicalStatus
            ? `Технічний стан борта буде змінено на «${getTechnicalStatusLabel(
                pendingTechnicalStatus,
              )}».`
            : ''
        }
        loading={actionLoading === 'technical_status'}
        onCancel={() => {
          if (!isActionBusy) {
            setPendingTechnicalStatus(null);
          }
        }}
        onConfirm={() => void confirmTechnicalStatusChange()}
        title="Змінити технічний стан?"
        visible={pendingTechnicalStatus !== null}
      />

      <ConfirmModal
        confirmLabel="Повернути"
        description="Борт знову стане активним і доступним для роботи. Активна зміна не створюється автоматично."
        loading={actionLoading === 'activate'}
        onCancel={() => {
          if (!isActionBusy) {
            setReturnConfirmVisible(false);
          }
        }}
        onConfirm={() => void confirmReturnToWork()}
        title="Повернути борт в роботу?"
        visible={returnConfirmVisible}
      />

      <ConfirmModal
        destructive
        confirmLabel="Видалити"
        description="Це постійна дія для помилково створеного борта без водія, активної зміни та історії."
        loading={actionLoading === 'delete'}
        onCancel={() => {
          if (!isActionBusy) {
            setDeleteConfirmVisible(false);
          }
        }}
        onConfirm={() => void confirmDelete()}
        title="Видалити борт?"
        visible={deleteConfirmVisible}
      />
    </>
  );
}

function AdminVehicleDetailHeader({
  onBack,
  onOpenActions,
}: {
  onBack(): void;
  onOpenActions(): void;
}) {
  return (
    <View style={styles.header}>
      <Pressable
        accessibilityLabel="Повернутися до списку бортів"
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
      <Pressable
        accessibilityLabel="Додаткові дії з бортом"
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
          name={{ ios: 'ellipsis', android: 'more_horiz', web: 'more_horiz' }}
          size={22}
          tintColor={colors.primary}
        />
      </Pressable>
    </View>
  );
}

function VehicleHero({ vehicle }: { vehicle: VehicleDto }) {
  return (
    <View style={styles.hero}>
      <Text
        maxFontSizeMultiplier={1.15}
        numberOfLines={2}
        style={styles.title}
      >
        Борт {vehicle.registrationNumber}
      </Text>
      <Text
        maxFontSizeMultiplier={1.15}
        numberOfLines={2}
        style={styles.subtitle}
      >
        {vehicle.name} · {getVehicleServiceClassLabel(vehicle.serviceClass)}
      </Text>
      <VehicleStatusPill status={vehicle.status} />
    </View>
  );
}

function VehicleStatusPill({ status }: { status: VehicleStatus }) {
  const tone = statusTone[status];

  return (
    <View
      accessibilityLabel={`Статус борта: ${getVehicleStatusLabel(status)}`}
      style={[styles.statusPill, { backgroundColor: tone.backgroundColor }]}
    >
      <View style={[styles.statusDot, { backgroundColor: tone.dotColor }]} />
      <Text style={[styles.statusPillText, { color: tone.color }]}>
        {getVehicleStatusLabel(status)}
      </Text>
    </View>
  );
}

function VehicleInfoCard({
  canChangeTechnicalStatus,
  maintenanceIssue,
  onOpenAssignedDriverActions,
  onOpenTechnicalStatus,
  vehicle,
}: {
  canChangeTechnicalStatus: boolean;
  maintenanceIssue: VehicleMaintenanceHistoryItem | null;
  onOpenAssignedDriverActions(): void;
  onOpenTechnicalStatus(): void;
  vehicle: VehicleDto;
}) {
  const technicalState = getTechnicalState(vehicle.status);
  const assignedDriverId = vehicle.assignedDriver?.id.trim() ?? '';
  const canOpenAssignedDriver = assignedDriverId.length > 0;

  return (
    <View style={styles.card}>
      <VehicleInfoRow
        accessibilityLabel={`Водій: ${
          vehicle.assignedDriver?.fullName ?? 'водія не призначено'
        }`}
        accessibilityHint={
          vehicle.assignedDriver
            ? 'Відкриє дії для закріпленого водія'
            : undefined
        }
        iconFallback="P"
        iconName={{ ios: 'person', android: 'person', web: 'person' }}
        isFirst
        label="Водій"
        onPress={
          canOpenAssignedDriver
            ? onOpenAssignedDriverActions
            : undefined
        }
        subtitle={
          vehicle.assignedDriver
            ? 'Закріплений за бортом'
            : 'Водій з’явиться після початку зміни'
        }
        value={vehicle.assignedDriver?.fullName ?? 'Водія не призначено'}
      />
      <VehicleInfoRow
        accessibilityLabel={`Активна зміна: ${
          vehicle.activeShift ? getVehicleActiveShiftLabel(vehicle) : 'немає'
        }`}
        iconFallback="↻"
        iconName={{ ios: 'clock', android: 'schedule', web: 'schedule' }}
        label="Активна зміна"
        subtitle={
          vehicle.activeShift
            ? `Початок: ${formatVehicleDateTime(vehicle.activeShift.startedAt)}`
            : 'Зміна не запущена'
        }
        value={
          vehicle.activeShift
            ? getVehicleActiveShiftLabel(vehicle)
            : 'Активної зміни немає'
        }
      />
      <VehicleInfoRow
        accessibilityLabel={`Технічний стан: ${technicalState.value}`}
        accessibilityHint="Відкриє зміну технічного стану борта"
        iconFallback="✓"
        iconName={{
          ios: 'wrench.and.screwdriver',
          android: 'build',
          web: 'build',
        }}
        label="Технічний стан"
        onPress={canChangeTechnicalStatus ? onOpenTechnicalStatus : undefined}
        rightPill={technicalState.pill}
        rightTone={technicalState.tone}
        subtitle={technicalState.subtitle}
        value={technicalState.value}
      />
      {maintenanceIssue ? (
        <VehicleInfoRow
          accessibilityLabel={`Причина ремонту: ${formatStoredBreakdownDescription(maintenanceIssue.description)}`}
          iconFallback="!"
          iconName={{
            ios: 'exclamationmark.triangle',
            android: 'warning',
            web: 'warning',
          }}
          label="Причина ремонту"
          rightPill="Відкрито"
          rightTone="warning"
          subtitle="Вказано під час переведення борта у ремонт"
          value={formatStoredBreakdownDescription(maintenanceIssue.description)}
        />
      ) : null}
    </View>
  );
}

const getOpenMaintenanceIssue = (
  maintenanceHistory: readonly VehicleMaintenanceHistoryItem[],
) => maintenanceHistory.find((item) => item.status === 'open') ?? null;

function VehicleInfoRow({
  accessibilityHint,
  accessibilityLabel,
  iconFallback,
  iconName,
  isFirst = false,
  label,
  rightPill,
  rightTone = 'muted',
  subtitle,
  value,
  onPress,
}: {
  accessibilityHint?: string;
  accessibilityLabel: string;
  iconFallback: string;
  iconName: SymbolViewProps['name'];
  isFirst?: boolean;
  label: string;
  onPress?: () => void;
  rightPill?: string;
  rightTone?: DetailTone;
  subtitle: string;
  value: string;
}) {
  const isInteractive = Boolean(onPress);
  const rowContent = (
    <>
      <View style={styles.rowIconBox}>
        <SymbolView
          fallback={<Text style={styles.rowIconFallback}>{iconFallback}</Text>}
          name={iconName}
          size={22}
          tintColor={colors.primary}
        />
      </View>
      <View style={styles.rowCopy}>
        <Text maxFontSizeMultiplier={1.15} style={styles.rowLabel}>
          {label}
        </Text>
        <Text
          maxFontSizeMultiplier={1.15}
          numberOfLines={2}
          style={styles.rowValue}
        >
          {value}
        </Text>
        <Text
          maxFontSizeMultiplier={1.15}
          numberOfLines={2}
          style={styles.rowSubtitle}
        >
          {subtitle}
        </Text>
      </View>
      {rightPill ? (
        <View style={[styles.smallPill, getSmallPillStyle(rightTone)]}>
          <Text style={[styles.smallPillText, getSmallPillTextStyle(rightTone)]}>
            {rightPill}
          </Text>
        </View>
      ) : null}
      {isInteractive ? <Text style={styles.infoChevron}>›</Text> : null}
    </>
  );

  if (isInteractive) {
    return (
      <Pressable
        accessibilityHint={accessibilityHint ?? 'Відкриє картку закріпленого водія'}
        accessibilityLabel={accessibilityLabel}
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [
          styles.infoRow,
          !isFirst && styles.rowDivider,
          pressed && styles.pressed,
        ]}
      >
        {rowContent}
      </Pressable>
    );
  }

  return (
    <View
      accessibilityLabel={accessibilityLabel}
      style={[styles.infoRow, !isFirst && styles.rowDivider]}
    >
      {rowContent}
    </View>
  );
}

function VehicleActionsCard({
  actionLoading,
  canDeactivate,
  canDelete,
  canReturnToWork,
  onDeactivate,
  onDelete,
  onReturnToWork,
}: {
  actionLoading: string | null;
  canDeactivate: boolean;
  canDelete: boolean;
  canReturnToWork: boolean;
  onDeactivate(): void;
  onDelete(): void;
  onReturnToWork(): void;
}) {
  const actions = useMemo(
    () => [
      canReturnToWork
        ? {
            accessibilityLabel: 'Повернути борт в роботу',
            destructive: false,
            iconFallback: '✓',
            iconName: {
              ios: 'checkmark.circle',
              android: 'check_circle',
              web: 'check_circle',
            } satisfies SymbolViewProps['name'],
            label: 'Повернути в роботу',
            loading: actionLoading === 'activate',
            onPress: onReturnToWork,
          }
        : null,
      canDeactivate
        ? {
            accessibilityLabel: 'Деактивувати борт',
            destructive: true,
            iconFallback: '!',
            iconName: {
              ios: 'nosign',
              android: 'block',
              web: 'block',
            } satisfies SymbolViewProps['name'],
            label: 'Деактивувати борт',
            loading: actionLoading === 'deactivate',
            onPress: onDeactivate,
          }
        : null,
      canDelete
        ? {
            accessibilityLabel: 'Повністю видалити борт',
            destructive: true,
            iconFallback: '!',
            iconName: {
              ios: 'trash',
              android: 'delete',
              web: 'delete',
            } satisfies SymbolViewProps['name'],
            label: 'Повністю видалити борт',
            loading: actionLoading === 'delete',
            onPress: onDelete,
          }
        : null,
    ].filter((action): action is NonNullable<typeof action> => Boolean(action)),
    [
      actionLoading,
      canDeactivate,
      canDelete,
      canReturnToWork,
      onDeactivate,
      onDelete,
      onReturnToWork,
    ],
  );

  if (actions.length === 0) {
    return (
      <View style={styles.card}>
        <Text style={styles.emptyActionsText}>
          Для поточного стану борта немає доступних швидких дій.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      {actions.map((action, index) => (
        <VehicleActionRow
          {...action}
          disabled={actionLoading !== null}
          isFirst={index === 0}
          key={action.label}
        />
      ))}
    </View>
  );
}

function VehicleActionRow({
  accessibilityLabel,
  destructive,
  disabled,
  iconFallback,
  iconName,
  isFirst = false,
  label,
  loading,
  onPress,
}: {
  accessibilityLabel: string;
  destructive: boolean;
  disabled: boolean;
  iconFallback: string;
  iconName: SymbolViewProps['name'];
  isFirst?: boolean;
  label: string;
  loading: boolean;
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ busy: loading, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionRow,
        !isFirst && styles.rowDivider,
        pressed && styles.pressed,
        disabled && styles.disabledRow,
      ]}
    >
      <View
        style={[
          styles.rowIconBox,
          destructive && styles.destructiveIconBox,
        ]}
      >
        <SymbolView
          fallback={<Text style={styles.rowIconFallback}>{iconFallback}</Text>}
          name={iconName}
          size={22}
          tintColor={destructive ? colors.danger : colors.primary}
        />
      </View>
      <Text
        maxFontSizeMultiplier={1.15}
        style={[styles.actionLabel, destructive && styles.destructiveText]}
      >
        {label}
      </Text>
      {loading ? (
        <ActivityIndicator color={destructive ? colors.danger : colors.primary} />
      ) : (
        <Text
          style={[styles.actionChevron, destructive && styles.destructiveText]}
        >
          ›
        </Text>
      )}
    </Pressable>
  );
}

function VehicleMenuRow({
  accessibilityLabel,
  disabled = false,
  destructive = false,
  iconFallback,
  iconName,
  label,
  onPress,
}: {
  accessibilityLabel: string;
  disabled?: boolean;
  destructive?: boolean;
  iconFallback: string;
  iconName: SymbolViewProps['name'];
  label: string;
  onPress(): void;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.menuRow,
        pressed && !disabled && styles.pressed,
        disabled && styles.disabledRow,
      ]}
    >
      <View
        style={[
          styles.rowIconBox,
          destructive && styles.destructiveIconBox,
        ]}
      >
        <SymbolView
          fallback={<Text style={styles.rowIconFallback}>{iconFallback}</Text>}
          name={iconName}
          size={21}
          tintColor={destructive ? colors.danger : colors.primary}
        />
      </View>
      <Text style={[styles.menuRowText, destructive && styles.destructiveText]}>
        {label}
      </Text>
    </Pressable>
  );
}

type VehicleHistoryEvent = {
  description: string;
  id: string;
  occurredAt: string;
  timeLabel: string;
  tone: DetailTone;
};

function VehicleHistoryCard({
  lifecycleHistory,
  maintenanceHistory,
  shiftHistory,
}: {
  lifecycleHistory: readonly VehicleLifecycleHistoryItem[];
  maintenanceHistory: readonly VehicleMaintenanceHistoryItem[];
  shiftHistory: readonly VehicleShiftHistoryItem[];
}) {
  const events = useMemo(
    () =>
      buildVehicleHistoryEvents({
        lifecycleHistory,
        maintenanceHistory,
        shiftHistory,
      }),
    [lifecycleHistory, maintenanceHistory, shiftHistory],
  );

  if (events.length === 0) {
    return (
      <View style={[styles.card, styles.emptyHistoryCard]}>
        <Text style={styles.emptyHistoryText}>Історії борта ще немає</Text>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      {events.map((item, index) => (
        <VehicleHistoryRow
          isFirst={index === 0}
          item={item}
          key={item.id}
        />
      ))}
    </View>
  );
}

function VehicleHistoryRow({
  isFirst,
  item,
}: {
  isFirst: boolean;
  item: VehicleHistoryEvent;
}) {
  return (
    <View style={[styles.historyRow, !isFirst && styles.rowDivider]}>
      <View
        style={[
          styles.historyIcon,
          item.tone === 'danger' && styles.historyIconDanger,
          item.tone === 'info' && styles.historyIconInfo,
          item.tone === 'success' && styles.historyIconSuccess,
          item.tone === 'warning' && styles.historyIconWarning,
        ]}
      >
        <Text style={styles.historyIconText}>•</Text>
      </View>
      <Text maxFontSizeMultiplier={1.15} style={styles.historyTime}>
        {item.timeLabel}
      </Text>
      <Text maxFontSizeMultiplier={1.15} style={styles.historyDescription}>
        {item.description}
      </Text>
    </View>
  );
}

function VehicleStateCard({
  actionLabel,
  children,
  onAction,
  title,
}: {
  children?: ReactNode;
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.stateCard}>
      <Text maxFontSizeMultiplier={1.15} style={styles.stateTitle}>
        {title}
      </Text>
      {children ? <View style={styles.stateBody}>{children}</View> : null}
      {actionLabel && onAction ? (
        <ActionButton onPress={onAction} variant="secondary">
          {actionLabel}
        </ActionButton>
      ) : null}
    </View>
  );
}

function VehicleDetailSkeleton() {
  return (
    <>
      <View style={styles.skeletonHero}>
        <ActivityIndicator color={colors.primary} />
        <Text style={styles.stateDescription}>Завантажуємо борт</Text>
      </View>
      <View style={styles.card}>
        {[0, 1, 2, 3].map((index) => (
          <View
            key={index}
            style={[styles.skeletonRow, index > 0 && styles.rowDivider]}
          />
        ))}
      </View>
      <Text style={styles.sectionTitle}>Дії</Text>
      <View style={styles.card}>
        <View style={styles.skeletonAction} />
      </View>
    </>
  );
}

const formatVehicleDateTime = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return `${String(date.getDate()).padStart(2, '0')}.${String(
    date.getMonth() + 1,
  ).padStart(2, '0')}, ${String(date.getHours()).padStart(2, '0')}:${String(
    date.getMinutes(),
  ).padStart(2, '0')}`;
};

const getVehicleHistoryTimeLabel = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return `${String(date.getDate()).padStart(2, '0')}.${String(
    date.getMonth() + 1,
  ).padStart(2, '0')}, ${String(date.getHours()).padStart(2, '0')}:${String(
    date.getMinutes(),
  ).padStart(2, '0')}`;
};

const getShiftHistoryDescription = (item: VehicleShiftHistoryItem) => {
  if (item.status === 'active') {
    return `Зміна активна: ${item.driver.fullName}`;
  }

  if (item.status === 'force_ended') {
    return `Зміну примусово завершено: ${item.driver.fullName}`;
  }

  return `Зміну завершено: ${item.driver.fullName}`;
};

const buildVehicleHistoryEvents = ({
  lifecycleHistory,
  maintenanceHistory,
  shiftHistory,
}: {
  lifecycleHistory: readonly VehicleLifecycleHistoryItem[];
  maintenanceHistory: readonly VehicleMaintenanceHistoryItem[];
  shiftHistory: readonly VehicleShiftHistoryItem[];
}): VehicleHistoryEvent[] => {
  const shiftEvents = shiftHistory.flatMap((item) => {
    const events: VehicleHistoryEvent[] = [
      {
        description: `Зміну розпочато: ${item.driver.fullName}`,
        id: `shift-start-${item.id}`,
        occurredAt: item.startedAt,
        timeLabel: getVehicleHistoryTimeLabel(item.startedAt),
        tone: 'info',
      },
    ];

    if (item.endedAt) {
      events.push({
        description: getShiftHistoryDescription(item),
        id: `shift-end-${item.id}`,
        occurredAt: item.endedAt,
        timeLabel: getVehicleHistoryTimeLabel(item.endedAt),
        tone: item.status === 'force_ended' ? 'warning' : 'success',
      });
    }

    return events;
  });

  const maintenanceEvents = maintenanceHistory.flatMap((item) => {
    const events: VehicleHistoryEvent[] = [
      {
        description:
          item.status === 'open'
            ? `Борт переведено в ремонт: ${formatStoredBreakdownDescription(item.description)}`
            : `Ремонт розпочато: ${formatStoredBreakdownDescription(item.description)}`,
        id: `maintenance-start-${item.id}`,
        occurredAt: item.startedAt,
        timeLabel: getVehicleHistoryTimeLabel(item.startedAt),
        tone: 'danger',
      },
    ];

    if (item.completedAt) {
      events.push({
        description: `Ремонт завершено: ${formatStoredBreakdownDescription(item.description)}`,
        id: `maintenance-complete-${item.id}`,
        occurredAt: item.completedAt,
        timeLabel: getVehicleHistoryTimeLabel(item.completedAt),
        tone: 'success',
      });
    }

    return events;
  });

  const lifecycleEvents = lifecycleHistory.map((item): VehicleHistoryEvent => ({
    description: item.description,
    id: `lifecycle-${item.id}`,
    occurredAt: item.createdAt,
    timeLabel: getVehicleHistoryTimeLabel(item.createdAt),
    tone: item.type === 'activated' ? 'success' : 'warning',
  }));

  return [...shiftEvents, ...maintenanceEvents, ...lifecycleEvents].sort(
    (left, right) => right.occurredAt.localeCompare(left.occurredAt),
  );
};

const getTechnicalState = (status: VehicleStatus) => {
  if (status === 'maintenance') {
    return {
      pill: 'Ремонт',
      subtitle: 'Борт тимчасово недоступний для роботи',
      tone: 'danger' as const,
      value: 'На ремонті',
    };
  }

  if (status === 'inactive') {
    return {
      pill: 'Неактивний',
      subtitle: 'Борт виведено з роботи',
      tone: 'muted' as const,
      value: 'Неактивний',
    };
  }

  if (status === 'in_use') {
    return {
      pill: 'У зміні',
      subtitle: 'Технічний стан не змінюється під час активної зміни',
      tone: 'info' as const,
      value: 'У зміні',
    };
  }

  return {
    pill: 'Справний',
    subtitle: 'Поточних технічних обмежень немає',
    tone: 'success' as const,
    value: 'Справний',
  };
};

const getSmallPillStyle = (tone: DetailTone) => {
  switch (tone) {
    case 'danger':
      return styles.smallPillDanger;
    case 'info':
      return styles.smallPillInfo;
    case 'success':
      return styles.smallPillSuccess;
    case 'warning':
      return styles.smallPillWarning;
    case 'muted':
    default:
      return styles.smallPillMuted;
  }
};

const getSmallPillTextStyle = (tone: DetailTone) => {
  switch (tone) {
    case 'danger':
      return styles.smallPillDangerText;
    case 'info':
      return styles.smallPillInfoText;
    case 'success':
      return styles.smallPillSuccessText;
    case 'warning':
      return styles.smallPillWarningText;
    case 'muted':
    default:
      return styles.smallPillMutedText;
  }
};

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: {
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 22,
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
  backIcon: {
    marginTop: -2,
    color: colors.primary,
    fontSize: 31,
    fontWeight: '600',
    lineHeight: 34,
  },
  headerIconFallback: {
    color: colors.primary,
    fontSize: 24,
    fontWeight: '800',
  },
  hero: {
    marginBottom: 18,
  },
  title: {
    color: colors.primary,
    fontSize: 28,
    fontWeight: '800',
    lineHeight: 34,
  },
  subtitle: {
    marginTop: 4,
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 20,
  },
  statusPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 99,
  },
  statusPillText: {
    fontSize: 14,
    fontWeight: '800',
    lineHeight: 17,
  },
  card: {
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 22,
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    ...shadows.card,
  },
  infoRow: {
    minHeight: 84,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    paddingVertical: 14,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  rowIconBox: {
    width: 44,
    height: 44,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: colors.surfaceMuted,
  },
  rowIconFallback: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: '800',
  },
  rowCopy: {
    flex: 1,
    minWidth: 0,
  },
  rowLabel: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '700',
    lineHeight: 15,
  },
  rowValue: {
    marginTop: 3,
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 20,
  },
  rowSubtitle: {
    marginTop: 2,
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  infoChevron: {
    marginLeft: 2,
    color: colors.primary,
    fontSize: 30,
    fontWeight: '500',
    lineHeight: 30,
  },
  smallPill: {
    maxWidth: 116,
    flexShrink: 0,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  smallPillText: {
    fontSize: 11,
    fontWeight: '800',
    lineHeight: 14,
  },
  smallPillSuccess: { backgroundColor: colors.successSoft },
  smallPillSuccessText: { color: colors.successStrong },
  smallPillInfo: { backgroundColor: colors.infoSoft },
  smallPillInfoText: { color: colors.info },
  smallPillWarning: { backgroundColor: colors.warningAccentSoft },
  smallPillWarningText: { color: colors.warningAccent },
  smallPillDanger: { backgroundColor: colors.dangerSoft },
  smallPillDangerText: { color: colors.danger },
  smallPillMuted: { backgroundColor: colors.disabled },
  smallPillMutedText: { color: colors.textSecondary },
  sectionTitle: {
    marginTop: 22,
    marginBottom: 10,
    color: colors.primaryText,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.2,
    textTransform: 'uppercase',
  },
  actionRow: {
    minHeight: 70,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    paddingVertical: 13,
  },
  actionLabel: {
    flex: 1,
    minWidth: 0,
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 20,
  },
  actionChevron: {
    color: colors.primary,
    fontSize: 25,
    fontWeight: '500',
    lineHeight: 25,
  },
  destructiveIconBox: {
    backgroundColor: colors.dangerSoft,
  },
  destructiveText: {
    color: colors.danger,
  },
  disabledRow: {
    opacity: 0.56,
  },
  emptyActionsText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 20,
    paddingVertical: 18,
    textAlign: 'center',
  },
  historyRow: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
  },
  historyIcon: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: colors.disabled,
  },
  historyIconDanger: { backgroundColor: colors.dangerSoft },
  historyIconInfo: { backgroundColor: colors.infoSoft },
  historyIconSuccess: { backgroundColor: colors.successSoft },
  historyIconWarning: { backgroundColor: colors.warningAccentSoft },
  historyIconText: {
    color: colors.primary,
    fontSize: 18,
    fontWeight: '800',
    lineHeight: 19,
  },
  historyTime: {
    width: 74,
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 16,
  },
  historyDescription: {
    flex: 1,
    minWidth: 0,
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  emptyHistoryCard: {
    alignItems: 'center',
    paddingVertical: 18,
  },
  emptyHistoryText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  actionErrorCard: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: 18,
    backgroundColor: colors.dangerSurface,
    padding: 14,
  },
  actionErrorText: {
    color: colors.dangerStrong,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 19,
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
  menuRowText: {
    flex: 1,
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 20,
  },
  menuDisabledHint: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
    marginTop: 12,
  },
  menuEmptyText: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 21,
  },
  stateCard: {
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 22,
    backgroundColor: colors.surface,
    padding: 18,
    ...shadows.card,
  },
  stateTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '800',
    lineHeight: 22,
  },
  stateBody: {
    marginTop: 8,
    marginBottom: 14,
  },
  stateDescription: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 20,
  },
  skeletonHero: {
    alignItems: 'center',
    gap: 10,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 22,
    backgroundColor: colors.surface,
    padding: 22,
    ...shadows.card,
  },
  skeletonRow: {
    height: 82,
  },
  skeletonAction: {
    height: 70,
  },
  pressed: { opacity: 0.78 },
});
