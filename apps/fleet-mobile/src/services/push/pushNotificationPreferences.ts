import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const preferenceKey = 'fleet.push-notifications.preference.v1';
const androidChannelMigrationKey = 'fleet.push-notifications.android-channel-migration.v1';

export type PushNotificationPreference = 'deferred' | 'unknown';

const isNative = () => Platform.OS === 'ios' || Platform.OS === 'android';

/**
 * Keeps the product-level answer separate from the OS permission. A user who
 * selects “Not now” is not prompted again automatically on this installation.
 */
export const loadPushNotificationPreference = async (): Promise<PushNotificationPreference> => {
  if (!isNative()) return 'unknown';

  try {
    return (await SecureStore.getItemAsync(preferenceKey)) === 'deferred'
      ? 'deferred'
      : 'unknown';
  } catch {
    return 'unknown';
  }
};

export const deferPushNotificationPermission = async () => {
  if (!isNative()) return;

  try {
    await SecureStore.setItemAsync(preferenceKey, 'deferred', {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
  } catch {
    // The OS permission remains authoritative if secure persistence is absent.
  }
};

export const clearPushNotificationPreference = async () => {
  if (!isNative()) return;

  try {
    await SecureStore.deleteItemAsync(preferenceKey);
  } catch {
    // The next foreground check still reads the OS permission safely.
  }
};

export const hasCompletedAndroidChannelMigration = async () => {
  if (Platform.OS !== 'android') return true;

  try {
    return (await SecureStore.getItemAsync(androidChannelMigrationKey)) === 'completed';
  } catch {
    return false;
  }
};

export const completeAndroidChannelMigration = async () => {
  if (Platform.OS !== 'android') return;

  try {
    await SecureStore.setItemAsync(androidChannelMigrationKey, 'completed', {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
  } catch {
    // The channel remains usable; a later launch can safely retry the marker.
  }
};
