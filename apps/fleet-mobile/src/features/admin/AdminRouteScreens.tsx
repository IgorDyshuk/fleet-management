import { router, type Href, useLocalSearchParams, useNavigation } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { APP_PAGE_TRANSITION_DURATION_MS } from '@/constants/motion';
import { colors } from '@/constants/theme';
import { getWorkspaceRootHref } from '@/features/workspaceBackNavigation';
import { useAppServices } from '@/state/AppServicesProvider';

import { AdminCreateUserScreen } from './AdminCreateUserScreen';
import { AdminCreateVehicleScreen } from './AdminCreateVehicleScreen';
import { AdminEditUserScreen } from './AdminEditUserScreen';
import { AdminEditVehicleScreen } from './AdminEditVehicleScreen';
import { AdminUserDetailScreen } from './AdminUserDetailScreen';
import { AdminVehicleDetailScreen } from './AdminVehicleDetailScreen';

const getRouteId = (value?: string | string[]) =>
  Array.isArray(value) ? value[0] : value;

function AdminRouteFrame({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <View style={styles.screen}>{children}</View>
    </SafeAreaView>
  );
}

function AdminRouteLoading({ onBack, title }: { onBack(): void; title: string }) {
  return (
    <View style={styles.loadingScreen}>
      <View style={styles.loadingHeader}>
        <Pressable
          accessibilityLabel="Назад"
          accessibilityRole="button"
          onPress={onBack}
          style={styles.loadingBackButton}
        >
          <Text style={styles.loadingBackIcon}>‹</Text>
        </Pressable>
        <Text maxFontSizeMultiplier={1.15} style={styles.loadingTitle}>
          {title}
        </Text>
        <View style={styles.loadingHeaderSpacer} />
      </View>
      <View style={styles.loadingCard}>
        <ActivityIndicator color={colors.primary} />
      </View>
    </View>
  );
}

function AdminRouteContent({
  children,
  deferUntilTransition,
  onBack,
  title,
}: {
  children: ReactNode;
  deferUntilTransition: boolean;
  onBack(): void;
  title: string;
}) {
  const navigation = useNavigation();
  const [isTransitionComplete, setIsTransitionComplete] = useState(
    !deferUntilTransition,
  );

  useEffect(() => {
    if (!deferUntilTransition) {
      return;
    }

    let active = true;
    const addTransitionEndListener = navigation.addListener as unknown as (
      eventName: 'transitionEnd',
      listener: (event: { data?: { closing?: boolean } }) => void,
    ) => () => void;
    const showContent = () => {
      if (active) {
        setIsTransitionComplete(true);
      }
    };
    const unsubscribe = addTransitionEndListener('transitionEnd', (event) => {
      if (!event.data?.closing) {
        showContent();
      }
    });
    // A direct/deep-link mount may not emit transitionEnd. Keep it functional
    // without allowing content to replace the shell during a normal push.
    const fallbackTimer = setTimeout(
      showContent,
      APP_PAGE_TRANSITION_DURATION_MS + 80,
    );

    return () => {
      active = false;
      clearTimeout(fallbackTimer);
      unsubscribe();
    };
  }, [deferUntilTransition, navigation]);

  return isTransitionComplete ? (
    children
  ) : (
    <AdminRouteLoading onBack={onBack} title={title} />
  );
}

function useAdminRouteBack(fallbackHref: Href = getWorkspaceRootHref('admin')) {
  return useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }

    router.replace(fallbackHref);
  }, [fallbackHref]);
}

function useRequiredRouteId(
  value?: string | string[],
  getFallbackHref?: (id: string) => Href,
  rootFallbackHref: Href = getWorkspaceRootHref('admin'),
) {
  const id = getRouteId(value);
  const goBack = useAdminRouteBack(
    id && getFallbackHref ? getFallbackHref(id) : rootFallbackHref,
  );

  useEffect(() => {
    if (!id) {
      goBack();
    }
  }, [goBack, id]);

  return { goBack, id };
}

function useAdminBottomPadding() {
  const insets = useSafeAreaInsets();
  return Math.max(insets.bottom, 16);
}

function UserDetailRouteScreen({ workspace }: { workspace: 'admin' | 'logist' }) {
  const { adminUsersService, config, logistUsersService } = useAppServices();
  const { userId } = useLocalSearchParams<{ userId?: string | string[] }>();
  const rootFallbackHref: Href =
    workspace === 'logist'
      ? '/(app)/logist?tab=resources'
      : getWorkspaceRootHref('admin');
  const { goBack, id } = useRequiredRouteId(
    userId,
    undefined,
    rootFallbackHref,
  );
  const bottomPadding = useAdminBottomPadding();
  const service = workspace === 'logist' ? logistUsersService : adminUsersService;

  if (!id) {
    return <AdminRouteFrame>{null}</AdminRouteFrame>;
  }

  return (
    <AdminRouteFrame>
      <AdminRouteContent
        deferUntilTransition={config.apiMode === 'http'}
        onBack={goBack}
        title="Користувач"
      >
        <AdminUserDetailScreen
          bottomPadding={bottomPadding}
          onBack={goBack}
          onEditUser={(nextUserId) =>
            router.push(
              workspace === 'logist'
                ? `/(app)/logist/resources/drivers/${nextUserId}/edit`
                : `/(app)/admin/people/${nextUserId}/edit`,
            )
          }
          onUserMutated={() => undefined}
          reloadKey={0}
          service={service}
          userId={id}
        />
      </AdminRouteContent>
    </AdminRouteFrame>
  );
}

function EditUserRouteScreen({ workspace }: { workspace: 'admin' | 'logist' }) {
  const { adminUsersService, config, logistUsersService } = useAppServices();
  const { userId } = useLocalSearchParams<{ userId?: string | string[] }>();
  const { goBack, id } = useRequiredRouteId(
    userId,
    (nextUserId) =>
      workspace === 'logist'
        ? `/(app)/logist/resources/drivers/${nextUserId}`
        : `/(app)/admin/people/${nextUserId}`,
    workspace === 'logist'
      ? '/(app)/logist?tab=resources'
      : getWorkspaceRootHref('admin'),
  );
  const bottomPadding = useAdminBottomPadding();
  const service = workspace === 'logist' ? logistUsersService : adminUsersService;

  if (!id) {
    return <AdminRouteFrame>{null}</AdminRouteFrame>;
  }

  return (
    <AdminRouteFrame>
      <AdminRouteContent
        deferUntilTransition={config.apiMode === 'http'}
        onBack={goBack}
        title="Редагувати дані"
      >
        <AdminEditUserScreen
          bottomPadding={bottomPadding}
          onBack={goBack}
          onSaved={goBack}
          service={service}
          userId={id}
        />
      </AdminRouteContent>
    </AdminRouteFrame>
  );
}

export function AdminUserDetailRouteScreen() {
  return <UserDetailRouteScreen workspace="admin" />;
}

export function AdminEditUserRouteScreen() {
  return <EditUserRouteScreen workspace="admin" />;
}

export function LogistDriverDetailRouteScreen() {
  return <UserDetailRouteScreen workspace="logist" />;
}

export function LogistDriverEditRouteScreen() {
  return <EditUserRouteScreen workspace="logist" />;
}

export function AdminCreateUserRouteScreen() {
  const { adminUsersService, config } = useAppServices();
  const goBack = useAdminRouteBack();
  const bottomPadding = useAdminBottomPadding();

  return (
    <AdminRouteFrame>
      <AdminRouteContent
        deferUntilTransition={config.apiMode === 'http'}
        onBack={goBack}
        title="Новий користувач"
      >
        <AdminCreateUserScreen
          bottomPadding={bottomPadding}
          onBack={goBack}
          onCreated={goBack}
          service={adminUsersService}
        />
      </AdminRouteContent>
    </AdminRouteFrame>
  );
}

function VehicleDetailRouteScreen({ workspace }: { workspace: 'admin' | 'logist' }) {
  const { adminVehiclesService, config, logistVehiclesService } = useAppServices();
  const { vehicleId } = useLocalSearchParams<{
    vehicleId?: string | string[];
  }>();
  const rootFallbackHref: Href =
    workspace === 'logist'
      ? '/(app)/logist?tab=resources'
      : getWorkspaceRootHref('admin');
  const { goBack, id } = useRequiredRouteId(vehicleId, undefined, rootFallbackHref);
  const bottomPadding = useAdminBottomPadding();
  const service =
    workspace === 'logist' ? logistVehiclesService : adminVehiclesService;

  if (!id) {
    return <AdminRouteFrame>{null}</AdminRouteFrame>;
  }

  return (
    <AdminRouteFrame>
      <AdminRouteContent
        deferUntilTransition={config.apiMode === 'http'}
        onBack={goBack}
        title="Борт"
      >
        <AdminVehicleDetailScreen
          bottomPadding={bottomPadding}
          onBack={goBack}
          onEditVehicle={(nextVehicleId) =>
            router.push(
              workspace === 'logist'
                ? `/(app)/logist/resources/${nextVehicleId}/edit`
                : `/(app)/admin/vehicles/${nextVehicleId}/edit`,
            )
          }
          onOpenAssignedDriver={(assignedUserId) =>
            router.push(
              workspace === 'logist'
                ? `/(app)/logist/resources/drivers/${assignedUserId}`
                : `/(app)/admin/people/${assignedUserId}`,
            )
          }
          onVehicleDeleted={() => undefined}
          onVehicleMutated={() => undefined}
          service={service}
          vehicleId={id}
        />
      </AdminRouteContent>
    </AdminRouteFrame>
  );
}

export function AdminVehicleDetailRouteScreen() {
  return <VehicleDetailRouteScreen workspace="admin" />;
}

export function LogistVehicleDetailRouteScreen() {
  return <VehicleDetailRouteScreen workspace="logist" />;
}

function EditVehicleRouteScreen({ workspace }: { workspace: 'admin' | 'logist' }) {
  const { adminVehiclesService, config, logistVehiclesService } = useAppServices();
  const { vehicleId } = useLocalSearchParams<{
    vehicleId?: string | string[];
  }>();
  const { goBack, id } = useRequiredRouteId(
    vehicleId,
    (nextVehicleId) =>
      workspace === 'logist'
        ? `/(app)/logist/resources/${nextVehicleId}`
        : `/(app)/admin/vehicles/${nextVehicleId}`,
    workspace === 'logist'
      ? '/(app)/logist?tab=resources'
      : getWorkspaceRootHref('admin'),
  );
  const bottomPadding = useAdminBottomPadding();
  const service =
    workspace === 'logist' ? logistVehiclesService : adminVehiclesService;

  if (!id) {
    return <AdminRouteFrame>{null}</AdminRouteFrame>;
  }

  return (
    <AdminRouteFrame>
      <AdminRouteContent
        deferUntilTransition={config.apiMode === 'http'}
        onBack={goBack}
        title="Редагувати борт"
      >
        <AdminEditVehicleScreen
          bottomPadding={bottomPadding}
          onBack={goBack}
          onSaved={goBack}
          service={service}
          vehicleId={id}
        />
      </AdminRouteContent>
    </AdminRouteFrame>
  );
}

export function AdminEditVehicleRouteScreen() {
  return <EditVehicleRouteScreen workspace="admin" />;
}

export function LogistEditVehicleRouteScreen() {
  return <EditVehicleRouteScreen workspace="logist" />;
}

export function AdminCreateVehicleRouteScreen() {
  const { adminVehiclesService, config } = useAppServices();
  const goBack = useAdminRouteBack();
  const bottomPadding = useAdminBottomPadding();

  return (
    <AdminRouteFrame>
      <AdminRouteContent
        deferUntilTransition={config.apiMode === 'http'}
        onBack={goBack}
        title="Новий борт"
      >
        <AdminCreateVehicleScreen
          bottomPadding={bottomPadding}
          onBack={goBack}
          onCreated={(vehicle) =>
            router.replace(`/(app)/admin/vehicles/${vehicle.id}`)
          }
          service={adminVehiclesService}
        />
      </AdminRouteContent>
    </AdminRouteFrame>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas },
  screen: { flex: 1, overflow: 'hidden' },
  loadingScreen: { flex: 1, paddingHorizontal: 16 },
  loadingHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: 18,
    paddingTop: 8,
  },
  loadingBackButton: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 16,
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  loadingBackIcon: {
    color: colors.primary,
    fontSize: 42,
    fontWeight: '300',
    lineHeight: 43,
    marginTop: -5,
  },
  loadingTitle: {
    color: colors.primary,
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
  },
  loadingHeaderSpacer: { height: 48, width: 48 },
  loadingCard: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 20,
    justifyContent: 'center',
    minHeight: 112,
  },
});
