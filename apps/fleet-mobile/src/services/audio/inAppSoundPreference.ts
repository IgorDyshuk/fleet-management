import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const preferenceKey = 'fleet.in-app-sound.enabled.v1';

const isNative = () => Platform.OS === 'ios' || Platform.OS === 'android';

export async function loadInAppSoundPreference(): Promise<boolean> {
  if (!isNative()) return true;

  try {
    return (await SecureStore.getItemAsync(preferenceKey)) !== 'disabled';
  } catch {
    return true;
  }
}

export async function saveInAppSoundPreference(enabled: boolean) {
  if (!isNative()) return;

  try {
    await SecureStore.setItemAsync(
      preferenceKey,
      enabled ? 'enabled' : 'disabled',
      { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY },
    );
  } catch {
    // Sound remains controlled by the in-memory preference for this session.
  }
}
