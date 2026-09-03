import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { readPushEventData, type PushEventData } from './pushEvent';

const pendingEventKey = 'fleet.push-notifications.pending-event.v1';

const isNative = () => Platform.OS === 'ios' || Platform.OS === 'android';

/** Stores only the validated technical payload until the user signs in. */
export const savePendingPushEvent = async (event: PushEventData) => {
  if (!isNative()) return;

  try {
    await SecureStore.setItemAsync(pendingEventKey, JSON.stringify(event), {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
  } catch {
    // A missed deep link is preferable to persisting arbitrary OS payload data.
  }
};

export const loadPendingPushEvent = async (): Promise<PushEventData | null> => {
  if (!isNative()) return null;

  try {
    const raw = await SecureStore.getItemAsync(pendingEventKey);
    if (!raw) return null;
    return readPushEventData(JSON.parse(raw));
  } catch {
    return null;
  }
};

export const clearPendingPushEvent = async () => {
  if (!isNative()) return;

  try {
    await SecureStore.deleteItemAsync(pendingEventKey);
  } catch {
    // It is safe to retry deletion on a later application start.
  }
};
