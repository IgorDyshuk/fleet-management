import { useSegments } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, shadows } from '@/constants/theme';
import { useAuth } from '@/state/AuthProvider';
import { useFleet } from '@/state/FleetProvider';
import { useAppError } from '@/state/AppErrorProvider';

const AUTO_DISMISS_MS = 8_000;

export function FleetErrorNotification() {
  const { error: authError, clearError: clearAuthError } = useAuth();
  const { error: fleetError, clearError: clearFleetError } = useFleet();
  const { clearReportedError, reportedError } = useAppError();
  const segments = useSegments();
  const isAuthScreen = segments[0] === '(auth)';
  const error = reportedError ?? (isAuthScreen ? null : authError) ?? fleetError;
  const insets = useSafeAreaInsets();
  const [translateY] = useState(() => new Animated.Value(-180));

  const clearError = useCallback(() => {
    clearAuthError();
    clearFleetError();
    clearReportedError();
  }, [clearAuthError, clearFleetError, clearReportedError]);

  const dismiss = useCallback(() => {
    Animated.timing(translateY, {
      toValue: -180,
      duration: 180,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        clearError();
      }
    });
  }, [clearError, translateY]);

  useEffect(() => {
    if (!error) {
      return;
    }

    translateY.stopAnimation();
    translateY.setValue(-180);
    Animated.spring(translateY, {
      toValue: 0,
      damping: 18,
      stiffness: 190,
      mass: 0.8,
      useNativeDriver: true,
    }).start();

    const timer = setTimeout(dismiss, AUTO_DISMISS_MS);
    return () => clearTimeout(timer);
  }, [dismiss, error, translateY]);

  if (!error) {
    return null;
  }

  return (
    <View
      pointerEvents="box-none"
      style={[styles.overlay, { paddingTop: insets.top + 8 }]}
    >
      <Animated.View
        accessibilityLiveRegion="assertive"
        accessibilityRole="alert"
        style={[styles.notification, { transform: [{ translateY }] }]}
      >
        <View style={styles.icon}>
          <Text style={styles.iconText}>!</Text>
        </View>
        <View style={styles.copy}>
          <Text style={styles.title}>Не вдалося виконати дію</Text>
          <Text style={styles.message}>{error.message}</Text>
        </View>
        <Pressable
          accessibilityLabel="Закрити повідомлення"
          accessibilityRole="button"
          hitSlop={10}
          onPress={dismiss}
          style={({ pressed }) => [styles.closeButton, pressed && styles.closePressed]}
        >
          <Text style={styles.closeText}>×</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 10000, elevation: 10000, paddingHorizontal: 12 },
  notification: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, borderWidth: 1, borderColor: colors.dangerBorder, borderRadius: 17, backgroundColor: colors.dangerSurface, padding: 14, ...shadows.alert },
  icon: { width: 27, height: 27, alignItems: 'center', justifyContent: 'center', borderRadius: 99, backgroundColor: colors.danger },
  iconText: { color: colors.onPrimary, fontSize: 16, fontWeight: '900' },
  copy: { flex: 1 },
  title: { color: colors.dangerStrong, fontSize: 13, fontWeight: '800' },
  message: { marginTop: 3, color: colors.dangerStrong, fontSize: 12, lineHeight: 18 },
  closeButton: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: colors.dangerSoft },
  closePressed: { opacity: 0.65 },
  closeText: { color: colors.danger, fontSize: 20, fontWeight: '600', lineHeight: 22 },
});
