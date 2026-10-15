import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  Dimensions,
  type GestureResponderEvent,
  KeyboardAvoidingView,
  type LayoutChangeEvent,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';

import { FleetErrorNotification } from '@/components/FleetErrorNotification';
import { colors } from '@/constants/theme';

import {
  canStartModalSwipe,
  resolveModalCloseCompletion,
  resolveModalVisibilityTransition,
  shouldDismissModalSwipe,
} from './driverModalLifecycle';

const FALLBACK_SHEET_HIDDEN_OFFSET = Dimensions.get('window').height + 32;
const SHEET_EDGE_GAP = 16;
const BACKDROP_OPEN_DURATION_MS = 220;
const BACKDROP_CLOSE_DURATION_MS = 190;
const SHEET_OPEN_DURATION_MS = 420;
const SHEET_CLOSE_DURATION_MS = 420;
const FAST_BACKDROP_OPEN_DURATION_MS = 120;
const FAST_SHEET_OPEN_DURATION_MS = 180;
const FAST_SHEET_CLOSE_DURATION_MS = 180;
const FAST_BACKDROP_CLOSE_DURATION_MS = 120;
const FAST_CLOSE_COMPLETION_MS = FAST_SHEET_CLOSE_DURATION_MS + 32;
const CONTENT_TRANSITION_DURATION_MS = 180;
const CLOSE_COMPLETION_FALLBACK_MS = SHEET_CLOSE_DURATION_MS + 120;
const REANIMATED_SPRING_DURATION_FACTOR = 1.5;
const SWIPE_DISMISS_DISTANCE = 96;
const SWIPE_DISMISS_VELOCITY = 900;

interface DriverModalProps {
  visible: boolean;
  /** Monotonic signal for starting a controlled close animation. */
  closeSignal?: number;
  title: string;
  eyebrow?: string;
  children: ReactNode;
  footer?: ReactNode;
  underlay?: ReactNode;
  /** Invoked immediately when a dismiss gesture starts, before close motion.
   * Return true when the parent will hide the modal itself. */
  onRequestClose?: () => boolean | void;
  onClose?: () => void;
  onClosed?: () => void;
  dismissible?: boolean;
  showCloseButton?: boolean;
  openingAnimationSpeed?: 'default' | 'fast';
  /** Fixed-duration close for sheets followed by a stack transition. */
  closingAnimationSpeed?: 'default' | 'fast';
  /** Changes the modal page with a short in-place transition. */
  contentTransitionKey?: string;
}

export function DriverModal({
  visible,
  closeSignal,
  title,
  eyebrow,
  children,
  footer,
  underlay,
  onRequestClose,
  onClose,
  onClosed,
  dismissible = true,
  showCloseButton = true,
  openingAnimationSpeed = 'default',
  closingAnimationSpeed = 'default',
  contentTransitionKey,
}: DriverModalProps) {
  const [previousVisible, setPreviousVisible] = useState(visible);
  const [retainPresentation, setRetainPresentation] = useState(visible);
  const insets = useSafeAreaInsets();
  const backdropOpacity = useSharedValue(0);
  const sheetTranslateY = useSharedValue(FALLBACK_SHEET_HIDDEN_OFFSET);
  const contentOpacity = useSharedValue(1);
  const contentTranslateY = useSharedValue(0);
  const isClosingRef = useRef(false);
  const activeCloseTokenRef = useRef(0);
  const animatedVisibleRef = useRef(visible);
  const onCloseRef = useRef(onClose);
  const onRequestCloseRef = useRef(onRequestClose);
  const onClosedRef = useRef(onClosed);
  const pendingClosedNotificationRef = useRef(false);
  const previousVisibleRef = useRef(visible);
  const visibleRef = useRef(visible);
  const closeSignalRef = useRef(closeSignal ?? 0);
  const visibilityRevisionRef = useRef(0);
  const hasMeasuredSheetRef = useRef(false);
  const hasStartedOpeningRef = useRef(false);
  const isNativeModalShownRef = useRef(false);
  const closeFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const closeFallbackTokenRef = useRef<number | null>(null);
  const sheetHeightRef = useRef(FALLBACK_SHEET_HIDDEN_OFFSET);
  const gestureStartXRef = useRef(0);
  const gestureStartYRef = useRef(0);
  const gestureStartTimeRef = useRef(0);
  const contentTransitionKeyRef = useRef(contentTransitionKey);
  const backdropOpenDurationMs =
    openingAnimationSpeed === 'fast'
      ? FAST_BACKDROP_OPEN_DURATION_MS
      : BACKDROP_OPEN_DURATION_MS;
  const sheetOpenDurationMs =
    openingAnimationSpeed === 'fast'
      ? FAST_SHEET_OPEN_DURATION_MS
      : SHEET_OPEN_DURATION_MS;

  if (visible !== previousVisible) {
    setPreviousVisible(visible);
    if (visible) {
      setRetainPresentation(true);
    }
  }

  useLayoutEffect(() => {
    visibleRef.current = visible;
    onRequestCloseRef.current = onRequestClose;
    onCloseRef.current = onClose;
    onClosedRef.current = onClosed;

    if (visible !== previousVisibleRef.current) {
      previousVisibleRef.current = visible;
      visibilityRevisionRef.current += 1;
    }
  }, [onClose, onClosed, onRequestClose, visible]);

  const canDismiss = dismissible && Boolean(onClose || onRequestClose);
  const isPresented = visible || retainPresentation;

  useEffect(() => {
    if (isPresented || !pendingClosedNotificationRef.current) {
      return;
    }

    pendingClosedNotificationRef.current = false;
    onClosedRef.current?.();
  }, [isPresented]);

  const getSheetHiddenOffset = useCallback(
    () => sheetHeightRef.current + SHEET_EDGE_GAP,
    [],
  );

  const clearCloseFallback = useCallback((closeToken?: number) => {
    if (
      closeToken !== undefined &&
      closeFallbackTokenRef.current !== closeToken
    ) {
      return;
    }

    if (closeFallbackTimerRef.current) {
      clearTimeout(closeFallbackTimerRef.current);
      closeFallbackTimerRef.current = null;
    }
    closeFallbackTokenRef.current = null;
  }, []);

  const stopCurrentAnimation = useCallback(() => {
    cancelAnimation(backdropOpacity);
    cancelAnimation(sheetTranslateY);
  }, [backdropOpacity, sheetTranslateY]);

  const startOpeningAnimation = useCallback(() => {
    if (!visible) {
      return;
    }

    activeCloseTokenRef.current += 1;
    clearCloseFallback();
    isClosingRef.current = false;
    const hiddenOffset = getSheetHiddenOffset();

    scheduleOnUI((sheetHiddenOffset: number, backdropDuration: number, sheetDuration: number) => {
      'worklet';
      cancelAnimation(backdropOpacity);
      cancelAnimation(sheetTranslateY);
      backdropOpacity.value = 0;
      sheetTranslateY.value = sheetHiddenOffset;
      backdropOpacity.value = withTiming(1, {
        duration: backdropDuration,
        easing: Easing.out(Easing.quad),
        reduceMotion: ReduceMotion.System,
      });
      sheetTranslateY.value = withSpring(0, {
        duration:
          sheetDuration / REANIMATED_SPRING_DURATION_FACTOR,
        dampingRatio: 1,
        overshootClamping: true,
        reduceMotion: ReduceMotion.System,
      });
    }, hiddenOffset, backdropOpenDurationMs, sheetOpenDurationMs);
  }, [
    backdropOpacity,
    backdropOpenDurationMs,
    clearCloseFallback,
    getSheetHiddenOffset,
    sheetOpenDurationMs,
    sheetTranslateY,
    visible,
  ]);

  const resumeOpeningAnimation = useCallback(() => {
    activeCloseTokenRef.current += 1;
    clearCloseFallback();
    isClosingRef.current = false;
    hasStartedOpeningRef.current = true;

    scheduleOnUI((backdropDuration: number, sheetDuration: number) => {
      'worklet';
      cancelAnimation(backdropOpacity);
      cancelAnimation(sheetTranslateY);
      backdropOpacity.value = withTiming(1, {
        duration: backdropDuration,
        easing: Easing.out(Easing.quad),
        reduceMotion: ReduceMotion.System,
      });
      sheetTranslateY.value = withSpring(0, {
        duration:
          sheetDuration / REANIMATED_SPRING_DURATION_FACTOR,
        dampingRatio: 1,
        overshootClamping: true,
        reduceMotion: ReduceMotion.System,
      });
    }, backdropOpenDurationMs, sheetOpenDurationMs);
  }, [
    backdropOpacity,
    backdropOpenDurationMs,
    clearCloseFallback,
    sheetOpenDurationMs,
    sheetTranslateY,
  ]);

  const completeClose = useCallback(
    (
      notifyParent: boolean,
      closeToken: number,
      visibilityRevisionAtStart: number,
    ) => {
      const completion = resolveModalCloseCompletion({
        activeCloseToken: activeCloseTokenRef.current,
        closeToken,
        currentVisibilityRevision: visibilityRevisionRef.current,
        notifyParent,
        visible: visibleRef.current,
        visibilityRevisionAtStart,
      });

      if (completion === 'ignore') {
        clearCloseFallback(closeToken);
        return;
      }

      if (completion === 'resume') {
        clearCloseFallback(closeToken);
        resumeOpeningAnimation();
        return;
      }

      clearCloseFallback(closeToken);
      isClosingRef.current = false;
      hasMeasuredSheetRef.current = false;
      hasStartedOpeningRef.current = false;
      isNativeModalShownRef.current = false;
      pendingClosedNotificationRef.current = true;
      setRetainPresentation(false);

      if (notifyParent) {
        onCloseRef.current?.();
      }
    },
    [clearCloseFallback, resumeOpeningAnimation],
  );

  const animateClose = useCallback(
    (notifyParent: boolean) => {
      if (isClosingRef.current) {
        return;
      }

      isClosingRef.current = true;
      const closeToken = activeCloseTokenRef.current + 1;
      activeCloseTokenRef.current = closeToken;
      const visibilityRevisionAtStart = visibilityRevisionRef.current;
      const hiddenOffset = getSheetHiddenOffset();

      clearCloseFallback();
      closeFallbackTokenRef.current = closeToken;
      closeFallbackTimerRef.current = setTimeout(() => {
        completeClose(notifyParent, closeToken, visibilityRevisionAtStart);
      }, closingAnimationSpeed === 'fast' ? FAST_CLOSE_COMPLETION_MS : CLOSE_COMPLETION_FALLBACK_MS);

      scheduleOnUI(
        (sheetHiddenOffset: number, fastClose: boolean) => {
          'worklet';
          cancelAnimation(backdropOpacity);
          cancelAnimation(sheetTranslateY);
          backdropOpacity.value = withTiming(0, {
            duration: fastClose ? FAST_BACKDROP_CLOSE_DURATION_MS : BACKDROP_CLOSE_DURATION_MS,
            easing: Easing.in(Easing.quad),
            reduceMotion: ReduceMotion.System,
          });
          sheetTranslateY.value = fastClose ? withTiming(sheetHiddenOffset, {
            duration: FAST_SHEET_CLOSE_DURATION_MS,
            easing: Easing.out(Easing.quad),
            reduceMotion: ReduceMotion.System,
          }) : withSpring(sheetHiddenOffset, {
            duration:
              SHEET_CLOSE_DURATION_MS / REANIMATED_SPRING_DURATION_FACTOR,
            dampingRatio: 1,
            overshootClamping: true,
            reduceMotion: ReduceMotion.System,
          });
        },
        hiddenOffset,
        closingAnimationSpeed === 'fast',
      );
    },
    [
      backdropOpacity,
      clearCloseFallback,
      closingAnimationSpeed,
      completeClose,
      getSheetHiddenOffset,
      sheetTranslateY,
    ],
  );

  const requestClose = useCallback(() => {
    if (canDismiss) {
      if (onRequestCloseRef.current?.()) {
        return;
      }
      animateClose(Boolean(onCloseRef.current));
    }
  }, [animateClose, canDismiss]);

  const restoreSheetPosition = useCallback(() => {
    if (isClosingRef.current) {
      return;
    }

    scheduleOnUI(() => {
      'worklet';
      cancelAnimation(sheetTranslateY);
      sheetTranslateY.value = withSpring(0, {
        duration: 180,
        dampingRatio: 1,
        overshootClamping: true,
        reduceMotion: ReduceMotion.System,
      });
    });
  }, [sheetTranslateY]);

  const rememberGestureStart = useCallback((event: GestureResponderEvent) => {
    gestureStartXRef.current = event.nativeEvent.pageX;
    gestureStartYRef.current = event.nativeEvent.pageY;
    gestureStartTimeRef.current = Date.now();
  }, []);

  const shouldStartSwipe = useCallback(
    (event: GestureResponderEvent) => {
      const deltaX = event.nativeEvent.pageX - gestureStartXRef.current;
      const deltaY = event.nativeEvent.pageY - gestureStartYRef.current;

      return (
        canStartModalSwipe(canDismiss, isClosingRef.current) &&
        deltaY > 8 &&
        Math.abs(deltaY) > Math.abs(deltaX)
      );
    },
    [canDismiss],
  );

  const startSwipe = useCallback(() => {
    if (!canStartModalSwipe(canDismiss, isClosingRef.current)) {
      return;
    }

    stopCurrentAnimation();
    scheduleOnUI(() => {
      'worklet';
      backdropOpacity.value = 1;
    });
  }, [backdropOpacity, canDismiss, stopCurrentAnimation]);

  const moveSheetWithSwipe = useCallback(
    (event: GestureResponderEvent) => {
      if (isClosingRef.current) {
        return;
      }

      const deltaY = event.nativeEvent.pageY - gestureStartYRef.current;
      scheduleOnUI((offset: number) => {
        'worklet';
        sheetTranslateY.value = offset;
      }, Math.max(0, deltaY));
    },
    [sheetTranslateY],
  );

  const finishSwipe = useCallback(
    (event: GestureResponderEvent) => {
      if (isClosingRef.current) {
        return;
      }

      const deltaY = Math.max(
        0,
        event.nativeEvent.pageY - gestureStartYRef.current,
      );
      const elapsedMs = Math.max(1, Date.now() - gestureStartTimeRef.current);
      const velocityY = (deltaY / elapsedMs) * 1_000;

      if (shouldDismissModalSwipe({
        canDismiss,
        distance: deltaY,
        minimumDistance: SWIPE_DISMISS_DISTANCE,
        minimumVelocity: SWIPE_DISMISS_VELOCITY,
        velocity: velocityY,
      })) {
        requestClose();
        return;
      }

      restoreSheetPosition();
    },
    [canDismiss, requestClose, restoreSheetPosition],
  );

  const maybeStartOpening = useCallback(() => {
    if (
      !visible ||
      !isNativeModalShownRef.current ||
      !hasMeasuredSheetRef.current ||
      hasStartedOpeningRef.current
    ) {
      return;
    }

    hasStartedOpeningRef.current = true;
    startOpeningAnimation();
  }, [startOpeningAnimation, visible]);

  const rememberSheetHeight = useCallback(
    (event: LayoutChangeEvent) => {
      const measuredHeight = Math.ceil(event.nativeEvent.layout.height);

      if (measuredHeight > 0) {
        sheetHeightRef.current = measuredHeight;
        hasMeasuredSheetRef.current = true;
        maybeStartOpening();
      }
    },
    [maybeStartOpening],
  );

  const handleModalShow = useCallback(() => {
    isNativeModalShownRef.current = true;
    maybeStartOpening();
  }, [maybeStartOpening]);

  const backdropAnimatedStyle = useAnimatedStyle(
    () => ({ opacity: backdropOpacity.value }),
    [backdropOpacity],
  );
  const sheetAnimatedStyle = useAnimatedStyle(
    () => ({ transform: [{ translateY: sheetTranslateY.value }] }),
    [sheetTranslateY],
  );
  const contentAnimatedStyle = useAnimatedStyle(
    () => ({
      opacity: contentOpacity.value,
      transform: [{ translateY: contentTranslateY.value }],
    }),
    [contentOpacity, contentTranslateY],
  );

  useEffect(() => {
    if (
      contentTransitionKey === undefined ||
      contentTransitionKeyRef.current === contentTransitionKey
    ) {
      return;
    }

    contentTransitionKeyRef.current = contentTransitionKey;
    scheduleOnUI(() => {
      'worklet';
      cancelAnimation(contentOpacity);
      cancelAnimation(contentTranslateY);
      contentOpacity.value = 0;
      contentTranslateY.value = 12;
      contentOpacity.value = withTiming(1, {
        duration: CONTENT_TRANSITION_DURATION_MS,
        easing: Easing.out(Easing.quad),
        reduceMotion: ReduceMotion.System,
      });
      contentTranslateY.value = withTiming(0, {
        duration: CONTENT_TRANSITION_DURATION_MS,
        easing: Easing.out(Easing.quad),
        reduceMotion: ReduceMotion.System,
      });
    });
  }, [contentOpacity, contentTransitionKey, contentTranslateY]);

  useEffect(() => {
    const transition = resolveModalVisibilityTransition({
      isClosing: isClosingRef.current,
      previousVisible: animatedVisibleRef.current,
      retainPresentation,
      visible,
    });
    animatedVisibleRef.current = visible;

    if (transition === 'resume') {
      resumeOpeningAnimation();
      return;
    }

    if (transition === 'close') {
      animateClose(false);
    }
  }, [animateClose, resumeOpeningAnimation, retainPresentation, visible]);

  useEffect(() => {
    if (closeSignal === undefined || closeSignalRef.current === closeSignal) {
      return;
    }

    closeSignalRef.current = closeSignal;
    if (visible) {
      animateClose(true);
    }
  }, [animateClose, closeSignal, visible]);

  useEffect(
    () => () => {
      activeCloseTokenRef.current += 1;
      isClosingRef.current = false;
      clearCloseFallback();
      stopCurrentAnimation();
    },
    [clearCloseFallback, stopCurrentAnimation],
  );

  return (
    <Modal
      animationType="none"
      hardwareAccelerated
      onRequestClose={canDismiss ? requestClose : undefined}
      onShow={handleModalShow}
      presentationStyle="overFullScreen"
      statusBarTranslucent
      transparent
      visible={isPresented}
    >
      <View style={styles.modalRoot}>
        <Animated.View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.backdrop, backdropAnimatedStyle]}
        >
          <Pressable
            disabled={!canDismiss}
            onPress={requestClose}
            style={styles.backdropPressTarget}
          />
        </Animated.View>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          pointerEvents="box-none"
          style={styles.overlay}
        >
          {visible ? <FleetErrorNotification /> : null}
          {underlay ? (
            <View pointerEvents="none" style={styles.underlay}>
              {underlay}
            </View>
          ) : null}
          <Animated.View
            onLayout={rememberSheetHeight}
            style={[styles.sheet, sheetAnimatedStyle]}
          >
            <Animated.View style={contentAnimatedStyle}>
            <View
              onMoveShouldSetResponder={shouldStartSwipe}
              onResponderGrant={startSwipe}
              onResponderMove={moveSheetWithSwipe}
              onResponderRelease={finishSwipe}
              onResponderTerminate={restoreSheetPosition}
              onTouchStart={rememberGestureStart}
              style={styles.dragArea}
            >
              <View style={styles.handle} />
              <View style={styles.header}>
                <View style={styles.headerCopy}>
                  {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
                  <Text style={styles.title}>{title}</Text>
                </View>
                {canDismiss && showCloseButton ? (
                  <Pressable
                    accessibilityLabel="Закрити модальне вікно"
                    accessibilityRole="button"
                    hitSlop={12}
                    onPress={requestClose}
                    style={({ pressed }) => [
                      styles.closeButton,
                      pressed && styles.closeButtonPressed,
                    ]}
                  >
                    <Text style={styles.closeIcon}>×</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>

            <ScrollView
              bounces={false}
              contentContainerStyle={[
                styles.content,
                !footer && {
                  paddingBottom: Math.max(insets.bottom, 18),
                },
              ]}
              keyboardShouldPersistTaps="handled"
            >
              {children}
            </ScrollView>

            {footer ? (
              <View
                style={[
                  styles.footer,
                  { paddingBottom: Math.max(insets.bottom, 18) },
                ]}
              >
                {footer}
              </View>
            ) : null}
            </Animated.View>
          </Animated.View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.backdrop,
  },
  backdropPressTarget: {
    flex: 1,
  },
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  underlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 1,
  },
  sheet: {
    zIndex: 2,
    maxHeight: '92%',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: colors.surfaceMuted,
  },
  dragArea: {
    paddingTop: 10,
  },
  handle: {
    alignSelf: 'center',
    width: 42,
    height: 5,
    borderRadius: 99,
    backgroundColor: colors.borderStrong,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 16,
    paddingHorizontal: 20,
    paddingTop: 17,
  },
  headerCopy: {
    flex: 1,
  },
  eyebrow: {
    color: colors.textSecondary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  title: {
    marginTop: 4,
    color: colors.text,
    fontSize: 24,
    fontWeight: '800',
  },
  closeButton: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 17,
    backgroundColor: colors.primarySoft,
  },
  closeButtonPressed: {
    opacity: 0.68,
    transform: [{ scale: 0.94 }],
  },
  closeIcon: {
    color: colors.primary,
    fontSize: 24,
    fontWeight: '500',
    lineHeight: 27,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 12,
  },
  footer: {
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 20,
    paddingTop: 14,
  },
});
