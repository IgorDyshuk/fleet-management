import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  clearDriverUrgentAssignmentModalIntent,
  requestDriverUrgentAssignmentModal,
  subscribeToDriverUrgentAssignmentModal,
} from '../src/features/driver/driverUrgentAssignmentIntent.ts';
import { presentPushEvent } from '../src/services/push/pushEventPresentation.ts';

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

test('urgent push intent survives cold start, delivers once, and clears on session change', async () => {
  clearDriverUrgentAssignmentModalIntent();
  requestDriverUrgentAssignmentModal('trip-1');
  const opened = [];
  const unsubscribe = subscribeToDriverUrgentAssignmentModal((id) => opened.push(id));
  await tick();
  assert.deepEqual(opened, ['trip-1']);
  requestDriverUrgentAssignmentModal('trip-2');
  assert.deepEqual(opened, ['trip-1', 'trip-2']);
  unsubscribe();
  const unsubscribeAgain = subscribeToDriverUrgentAssignmentModal((id) => opened.push(id));
  await tick();
  assert.equal(opened.length, 2);
  unsubscribeAgain();
  requestDriverUrgentAssignmentModal('old-account-trip');
  clearDriverUrgentAssignmentModalIntent();
  const unsubscribeNewSession = subscribeToDriverUrgentAssignmentModal((id) => opened.push(id));
  await tick();
  assert.equal(opened.length, 2);
  unsubscribeNewSession();
});

test('urgent driver banner targets the existing timer instead of stacking a driver route', async () => {
  const event = {
    eventId: 'offer-1', notification: { kind: 'urgent_assignment_offered', priority: 'critical' },
    resources: [{ type: 'driver_trip', id: 'trip-1', version: 1 }],
  };
  assert.equal(presentPushEvent('driver', event).target.inPlaceDriverUrgentTripId, 'trip-1');
  assert.equal(presentPushEvent('logist', event).target.inPlaceDriverUrgentTripId, undefined);
  assert.equal(presentPushEvent('driver', {
    ...event, notification: { ...event.notification, kind: 'order_cancelled' },
  }).target.inPlaceDriverUrgentTripId, undefined);

  const readSource = (path) => readFile(new URL(`../src/${path}`, import.meta.url), 'utf8');
  const [provider, banner, screen] = await Promise.all([
    readSource('state/PushNotificationsProvider.tsx'),
    readSource('components/FleetErrorNotification.tsx'),
    readSource('features/driver/DriverScreen.tsx'),
  ]);
  const urgentBranch = provider.slice(provider.indexOf("if (synchronized.accessible && currentUser.role === 'driver'"), provider.indexOf('const plannedDriverTripId'));
  assert.match(urgentBranch, /urgent_assignment_offered/);
  assert.match(urgentBranch, /requestDriverUrgentAssignmentModal/);
  assert.match(urgentBranch, /return true/);
  assert.doesNotMatch(urgentBranch, /router\.push/);
  assert.match(banner, /dismiss\(\(\) => requestDriverUrgentAssignmentModal\(urgentTripId\)\)/);
  assert.match(screen, /subscribeToDriverUrgentAssignmentModal/);
  assert.match(screen, /notificationTrip\?\.priority === 'urgent' && notificationTrip.status === 'pending_driver'/);
});
