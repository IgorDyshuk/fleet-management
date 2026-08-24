import {
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';

import type { VehicleDto } from '@/features/admin/adminVehiclesModel';
import {
  getVehicleBreakdownFallbackNotifications,
} from '@/features/fleet/vehicleBreakdownInAppNotifications';
import { useAppServices } from './AppServicesProvider';
import { useAuth } from './AuthProvider';
import { useInAppNotifications } from './InAppNotificationsProvider';
import { useOrders } from './OrdersProvider';

const FOREGROUND_HTTP_FALLBACK_INTERVAL_MS = 2_000;

const isOpenOrder = (status: string) =>
  status !== 'completed' && status !== 'cancelled';

/**
 * The server is the normal source of `vehicle_breakdown_affected_orders`.
 * Until the zero-order variant is deployed, this foreground-only monitor
 * closes the gap for an open admin or logist application.
 */
export function VehicleBreakdownNotificationsProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { config, adminVehiclesService, logistVehiclesService } = useAppServices();
  const { currentUser } = useAuth();
  const { publishNotification } = useInAppNotifications();
  const { orderIds, ordersById } = useOrders();
  const previousVehiclesRef = useRef(
    new Map<string, Pick<VehicleDto, 'status' | 'version'>>(),
  );
  const [appState, setAppState] = useState(() => AppState.currentState ?? 'active');
  const isAppForeground = appState !== 'background' && appState !== 'inactive';
  const activeAssignedVehicleIds = useMemo(() => new Set(
    orderIds
      .map((id) => ordersById[id])
      .filter((order) => isOpenOrder(order.status))
      .map((order) => order.assignedVehicle?.id)
      .filter((vehicleId): vehicleId is string => Boolean(vehicleId)),
  ), [orderIds, ordersById]);

  useEffect(() => {
    previousVehiclesRef.current.clear();
  }, [currentUser?.id, currentUser?.role]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', setAppState);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (
      config.apiMode !== 'http'
      || !isAppForeground
      || (currentUser?.role !== 'admin' && currentUser?.role !== 'logist')
    ) {
      return undefined;
    }

    const role = currentUser.role;
    const vehiclesService = role === 'admin'
      ? adminVehiclesService
      : logistVehiclesService;
    let cancelled = false;
    let requestInFlight = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const synchronize = async () => {
      if (cancelled || requestInFlight) return;
      requestInFlight = true;
      try {
        const { items } = await vehiclesService.listVehicles({ status: 'all' });
        if (cancelled) return;

        const previousVehicles = previousVehiclesRef.current;
        if (previousVehicles.size > 0) {
          for (const notification of getVehicleBreakdownFallbackNotifications({
            activeAssignedVehicleIds,
            nextVehicles: items,
            previousVehicles,
            role,
          })) {
            publishNotification(notification);
          }
        }
        previousVehiclesRef.current = new Map(items.map((vehicle) => [
          vehicle.id,
          { status: vehicle.status, version: vehicle.version },
        ]));
      } catch {
        // The ordinary API error UI owns transport failures. Keep this fallback
        // passive and retry on the next foreground interval.
      } finally {
        requestInFlight = false;
        if (!cancelled) timer = setTimeout(synchronize, FOREGROUND_HTTP_FALLBACK_INTERVAL_MS);
      }
    };

    void synchronize();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [
    activeAssignedVehicleIds,
    adminVehiclesService,
    config.apiMode,
    currentUser?.id,
    currentUser?.role,
    isAppForeground,
    logistVehiclesService,
    publishNotification,
  ]);

  return children;
}
