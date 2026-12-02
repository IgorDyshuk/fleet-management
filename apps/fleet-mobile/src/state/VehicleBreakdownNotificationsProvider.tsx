import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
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
const RELEASED_ASSIGNMENT_MEMORY_MS = 15_000;

interface RecentlyAssignedOrders {
  observedAt: number;
  orders: readonly { id: string; orderNumber: string }[];
}

/**
 * The server is the normal source of `vehicle_breakdown_affected_orders`.
 * The foreground HTTP monitor is a fallback when the aggregate data-event is
 * late or unavailable. Its candidate is collapsed with order-level updates by
 * vehicle id before the user sees a banner.
 */
export function VehicleBreakdownNotificationsProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { config, realtime, adminVehiclesService, logistVehiclesService } = useAppServices();
  const { currentUser } = useAuth();
  const { presentationLifecycle, publishNotification } = useInAppNotifications();
  const {
    ensureLoaded: ensureOrdersLoaded,
    orderIds,
    ordersById,
    lastSuccessfulSyncAt,
  } = useOrders();
  // A manual list refresh retains its baseline. Restarting the monitor for
  // refreshing -> success would issue a second vehicle read after every pull.
  const hasOrdersBaseline = lastSuccessfulSyncAt !== null;
  const previousVehiclesRef = useRef(
    new Map<string, Pick<VehicleDto, 'status' | 'version'>>(),
  );
  const recentlyAssignedOrdersRef = useRef(new Map<string, RecentlyAssignedOrders>());
  const readSequenceRef = useRef(0);
  const appliedReadSequenceRef = useRef(0);
  const [appState, setAppState] = useState(() => AppState.currentState ?? 'active');
  const isAppForeground = appState !== 'background' && appState !== 'inactive';
  const assignedOrdersByVehicle = useMemo(() => {
    const ordersByVehicle = new Map<string, { id: string; orderNumber: string }[]>();
    for (const orderId of orderIds) {
      const order = ordersById[orderId];
      const vehicleId = order.status === 'assigned' ? order.assignedVehicle?.id : null;
      if (!vehicleId) continue;
      const vehicleOrders = ordersByVehicle.get(vehicleId) ?? [];
      vehicleOrders.push({ id: order.id, orderNumber: order.orderNumber });
      ordersByVehicle.set(vehicleId, vehicleOrders);
    }
    return ordersByVehicle;
  }, [orderIds, ordersById]);

  useLayoutEffect(() => presentationLifecycle.register('vehicles', async () => {
    if (config.apiMode !== 'http' || (currentUser?.role !== 'admin' && currentUser?.role !== 'logist')) return;
    const service = currentUser.role === 'admin' ? adminVehiclesService : logistVehiclesService;
    const sequence = ++readSequenceRef.current;
    const generation = presentationLifecycle.generation;
    const { items } = await service.listVehicles({ status: 'all' });
    if (generation !== presentationLifecycle.generation || sequence < appliedReadSequenceRef.current) return;
    appliedReadSequenceRef.current = sequence;
    previousVehiclesRef.current = new Map(items.map((vehicle) => [
      vehicle.id, { status: vehicle.status, version: vehicle.version },
    ]));
    recentlyAssignedOrdersRef.current.clear();
  }), [adminVehiclesService, config.apiMode, currentUser?.role, logistVehiclesService, presentationLifecycle]);

  useEffect(() => {
    previousVehiclesRef.current.clear();
    recentlyAssignedOrdersRef.current.clear();
  }, [currentUser?.id, currentUser?.role]);

  useEffect(() => {
    if (currentUser?.role === 'admin' || currentUser?.role === 'logist') {
      void ensureOrdersLoaded();
    }
  }, [currentUser?.id, currentUser?.role, ensureOrdersLoaded]);

  useEffect(() => {
    const now = Date.now();
    for (const [vehicleId, vehicleOrders] of assignedOrdersByVehicle) {
      recentlyAssignedOrdersRef.current.set(vehicleId, {
        observedAt: now,
        orders: vehicleOrders,
      });
    }
    for (const [vehicleId, recent] of recentlyAssignedOrdersRef.current) {
      if (
        !assignedOrdersByVehicle.has(vehicleId)
        && now - recent.observedAt > RELEASED_ASSIGNMENT_MEMORY_MS
      ) {
        recentlyAssignedOrdersRef.current.delete(vehicleId);
      }
    }
  }, [assignedOrdersByVehicle]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', setAppState);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (
      config.apiMode !== 'http'
      || !isAppForeground
      || !hasOrdersBaseline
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
      const sequence = ++readSequenceRef.current;
      const generation = presentationLifecycle.generation;
      try {
        const { items } = await vehiclesService.listVehicles({ status: 'all' });
        if (cancelled || generation !== presentationLifecycle.generation || sequence < appliedReadSequenceRef.current) return;
        appliedReadSequenceRef.current = sequence;

        const previousVehicles = previousVehiclesRef.current;
        if (previousVehicles.size > 0) {
          const now = Date.now();
          const affectedOrdersByVehicle = new Map<
            string,
            readonly { id: string; orderNumber: string }[]
          >();
          for (const [vehicleId, recent] of recentlyAssignedOrdersRef.current) {
            if (now - recent.observedAt <= RELEASED_ASSIGNMENT_MEMORY_MS) {
              affectedOrdersByVehicle.set(vehicleId, recent.orders);
            }
          }
          for (const notification of getVehicleBreakdownFallbackNotifications({
            affectedOrdersByVehicle,
            nextVehicles: items,
            previousVehicles,
            role,
          })) {
            publishNotification(notification);
          }
          for (const vehicle of items) {
            const previous = previousVehicles.get(vehicle.id);
            if (previous?.status !== 'maintenance' && vehicle.status === 'maintenance') {
              recentlyAssignedOrdersRef.current.delete(vehicle.id);
            }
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
        if (!cancelled && !realtime) timer = setTimeout(synchronize, FOREGROUND_HTTP_FALLBACK_INTERVAL_MS);
      }
    };

    void synchronize();
    const unsubscribe = realtime?.subscribe(async (batch) => {
      if (batch.resync || batch.resources.some((resource) => resource.kind === 'vehicle')) await synchronize();
    });
    return () => {
      unsubscribe?.();
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [
    adminVehiclesService,
    config.apiMode,
    currentUser?.id,
    currentUser?.role,
    isAppForeground,
    logistVehiclesService,
    hasOrdersBaseline,
    realtime,
    presentationLifecycle,
    publishNotification,
  ]);

  return children;
}
