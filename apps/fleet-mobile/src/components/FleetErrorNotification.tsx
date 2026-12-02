import { requestDriverUrgentAssignmentModal } from '@/features/driver/driverUrgentAssignmentIntent';
import { router, useSegments } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, shadows } from '@/constants/theme';
import { requestDriverPlannedAssignmentModal } from '@/features/driver/driverPlannedAssignmentIntent';
import { useAuth } from '@/state/AuthProvider';
import { useFleet } from '@/state/FleetProvider';
import { useAppError } from '@/state/AppErrorProvider';
import { useInAppNotifications } from '@/state/InAppNotificationsProvider';

const AUTO_DISMISS_MS = 8_000;

export function FleetErrorNotification() {
  const { error: authError, clearError: clearAuthError } = useAuth();
  const { error: fleetError, clearError: clearFleetError } = useFleet();
  const {
    clearReportedError,
    clearReportedInfo,
    reportedError,
    reportedInfo,
  } = useAppError();
  const {
    activeNotification,
    dismissNotification,
  } = useInAppNotifications();
  const segments = useSegments();
  const isAuthScreen = segments[0] === '(auth)';
  const error = reportedError ?? (isAuthScreen ? null : authError) ?? fleetError;
  const notification = useMemo(() => {
    if (error) {
      return {
        message: error.message,
        target: null,
        title: 'Не вдалося виконати дію',
        tone: 'error' as const,
      };
    }
    if (reportedInfo) {
      return { ...reportedInfo, target: null, tone: 'info' as const };
    }
    if (!activeNotification) {
      return null;
    }
    return {
      ...activeNotification,
      tone: activeNotification.priority === 'critical'
        ? 'error' as const
        : activeNotification.priority === 'high'
          ? 'warning' as const
          : 'info' as const,
    };
  }, [activeNotification, error, reportedInfo]);
  const insets = useSafeAreaInsets();
  const [translateY] = useState(() => new Animated.Value(-180));

  const clearError = useCallback(() => {
    clearAuthError();
    clearFleetError();
    clearReportedError();
    clearReportedInfo();
  }, [
    clearAuthError,
    clearFleetError,
    clearReportedError,
    clearReportedInfo,
  ]);

  const dismiss = useCallback((afterDismiss?: () => void) => {
    Animated.timing(translateY, {
      toValue: -180,
      duration: 180,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        if (activeNotification && !error && !reportedInfo) {
          dismissNotification(activeNotification.id);
        } else {
          clearError();
        }
        afterDismiss?.();
      }
    });
  }, [
    activeNotification,
    clearError,
    dismissNotification,
    error,
    reportedInfo,
    translateY,
  ]);

  const openTarget = useCallback(() => {
    if (!notification?.target) {
      return;
    }
    const urgentTripId = notification.target.inPlaceDriverUrgentTripId;
    if (urgentTripId) {
      dismiss(() => requestDriverUrgentAssignmentModal(urgentTripId));
      return;
    }
    const plannedTripId = notification.target.inPlaceDriverPlannedTripId;
    if (plannedTripId) {
      // Let the banner finish leaving first. Opening the modal in the same
      // frame makes the two native animations visibly fight each other.
      dismiss(() => requestDriverPlannedAssignmentModal(plannedTripId));
      return;
    }
    router.push(notification.target.href as never);
    dismiss();
  }, [dismiss, notification]);

  useEffect(() => {
    if (!notification) {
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
  }, [dismiss, notification, translateY]);

  if (!notification) {
    return null;
  }

  return (
    <View
      pointerEvents="box-none"
      style={[styles.overlay, { paddingTop: insets.top + 8 }]}
    >
      <Animated.View
        accessibilityLiveRegion={notification.tone === 'error' ? 'assertive' : 'polite'}
        accessibilityRole="alert"
        style={[
          styles.notification,
          notification.tone === 'info' && styles.notificationInfo,
          notification.tone === 'warning' && styles.notificationWarning,
          { transform: [{ translateY }] },
        ]}
      >
        <Pressable
          accessibilityLabel={`${notification.title}. ${notification.message}${notification.target ? ` ${notification.target.accessibilityLabel}` : ''}`}
          accessibilityRole={notification.target ? 'button' : undefined}
          disabled={!notification.target}
          onPress={openTarget}
          style={styles.notificationContent}
        >
          <View
            style={[
              styles.icon,
              notification.tone === 'info' && styles.iconInfo,
              notification.tone === 'warning' && styles.iconWarning,
            ]}
          >
            <Text style={styles.iconText}>{notification.tone === 'info' ? 'i' : '!'}</Text>
          </View>
          <View style={styles.copy}>
            <Text
              style={[
                styles.title,
                notification.tone === 'info' && styles.titleInfo,
                notification.tone === 'warning' && styles.titleWarning,
              ]}
            >
              {notification.title}
            </Text>
            <Text
              style={[
                styles.message,
                notification.tone === 'info' && styles.messageInfo,
                notification.tone === 'warning' && styles.messageWarning,
              ]}
            >
              {notification.message}
            </Text>
          </View>
        </Pressable>
        <Pressable
          accessibilityLabel="Закрити повідомлення"
          accessibilityRole="button"
          hitSlop={10}
          onPress={() => dismiss()}
          style={({ pressed }) => [styles.closeButton, pressed && styles.closePressed]}
        >
          <Text style={[styles.closeText, notification.tone === 'info' && styles.closeTextInfo]}>×</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 10000, elevation: 10000, paddingHorizontal: 12 },
  notification: { flexDirection: 'row', alignItems: 'flex-start', gap: 11, borderWidth: 1, borderColor: colors.dangerBorder, borderRadius: 17, backgroundColor: colors.dangerSurface, padding: 14, ...shadows.alert },
  notificationInfo: { borderColor: colors.info, backgroundColor: colors.infoSoft },
  notificationWarning: { borderColor: colors.warningAccent, backgroundColor: colors.warningSoft },
  notificationContent: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 11 },
  icon: { width: 27, height: 27, alignItems: 'center', justifyContent: 'center', borderRadius: 99, backgroundColor: colors.danger },
  iconInfo: { backgroundColor: colors.info },
  iconWarning: { backgroundColor: colors.warningAccent },
  iconText: { color: colors.onPrimary, fontSize: 16, fontWeight: '900' },
  copy: { flex: 1 },
  title: { color: colors.dangerStrong, fontSize: 13, fontWeight: '800' },
  titleInfo: { color: colors.primary },
  titleWarning: { color: colors.warning },
  message: { marginTop: 3, color: colors.dangerStrong, fontSize: 12, lineHeight: 18 },
  messageInfo: { color: colors.primary },
  messageWarning: { color: colors.warning },
  closeButton: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: colors.dangerSoft },
  closePressed: { opacity: 0.65 },
  closeText: { color: colors.danger, fontSize: 20, fontWeight: '600', lineHeight: 22 },
  closeTextInfo: { color: colors.info },
});
