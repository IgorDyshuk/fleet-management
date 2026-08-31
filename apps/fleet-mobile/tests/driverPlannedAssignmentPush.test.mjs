import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(testDirectory, '../../..');
const readRepositoryFile = (path) => readFile(join(repositoryRoot, path), 'utf8');

test('driver planned-assignment push and foreground banner open its trip modal in place', async () => {
  const [pushProvider, driverScreen, notificationModel, banner, intent] = await Promise.all([
    readRepositoryFile('apps/fleet-mobile/src/state/PushNotificationsProvider.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/driver/DriverScreen.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/driver/driverInAppNotifications.ts'),
    readRepositoryFile('apps/fleet-mobile/src/components/FleetErrorNotification.tsx'),
    readRepositoryFile('apps/fleet-mobile/src/features/driver/driverPlannedAssignmentIntent.ts'),
  ]);

  assert.ok(pushProvider.includes("event.notification?.kind === 'planned_assignment_created'"));
  assert.ok(pushProvider.includes("firstResourceId(event, 'driver_trip')"));
  assert.ok(pushProvider.includes('requestDriverPlannedAssignmentModal(plannedDriverTripId)'));
  assert.ok(driverScreen.includes('subscribeToDriverPlannedAssignmentModal'));
  assert.ok(driverScreen.includes('setTripToInspect(assignedTrip)'));
  assert.ok(notificationModel.includes('inPlaceDriverPlannedTripId: trip.id'));
  assert.ok(notificationModel.includes('plannedAssignmentIdentity'));
  assert.ok(notificationModel.includes('nextTrip.assignmentId !== previousTrip.assignmentId'));
  assert.ok(notificationModel.includes('closedAssignmentStatuses.has(previousTrip.status)'));
  assert.ok(banner.includes('notification.target.inPlaceDriverPlannedTripId'));
  assert.ok(banner.includes('dismiss(() => requestDriverPlannedAssignmentModal(plannedTripId))'));
  assert.ok(banner.includes('afterDismiss?.()'));
  assert.ok(intent.includes('let pendingTripId: string | null = null'));
  assert.ok(intent.includes('setTimeout(deliverPendingIntent, 0)'));
  assert.ok(pushProvider.indexOf('requestDriverPlannedAssignmentModal(plannedDriverTripId)') < pushProvider.indexOf('router.push(presentation.target.href as never)'));
});

test('all other push responses keep the established router target behavior', async () => {
  const pushProvider = await readRepositoryFile(
    'apps/fleet-mobile/src/state/PushNotificationsProvider.tsx',
  );

  assert.ok(pushProvider.includes('router.push(presentation.target.href as never)'));
  assert.ok(pushProvider.includes('if (!synchronized.accessible || !presentation?.target)'));
});
