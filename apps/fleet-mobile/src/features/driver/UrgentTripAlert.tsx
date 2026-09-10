import type { DriverTrip } from '@project-fleet/shared';
import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import { useEffect, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { useInAppSound } from '@/state/InAppSoundProvider';

import {
  shouldPlayDriverUrgentTripAlert,
  type DriverUrgentTripAlertAppState,
} from './driverUrgentTripAlert';

const ALERT_REPEAT_MS = 1_000;
const urgentAssignmentAlert = require('../../../assets/sounds/urgent-assignment-alert.wav');

interface UrgentTripAlertProps {
  closingTripId: string | null;
  trip: DriverTrip | null | undefined;
}

function normalizeAppState(
  appState: AppStateStatus | null,
): DriverUrgentTripAlertAppState {
  return appState === 'active' || appState === 'background' || appState === 'inactive'
    ? appState
    : 'unknown';
}

/**
 * Foreground-only sound for a pending urgent offer. This lives beside the
 * workspace, rather than the modal, so minimizing that modal never silences it.
 */
export function UrgentTripAlert({ closingTripId, trip }: UrgentTripAlertProps) {
  const player = useAudioPlayer(urgentAssignmentAlert);
  const { isReady, soundEnabled } = useInAppSound();
  const [appState, setAppState] = useState(() => normalizeAppState(AppState.currentState));
  const shouldPlay = isReady
    && soundEnabled
    && shouldPlayDriverUrgentTripAlert({
      appState,
      closingTripId,
      trip,
    });

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      setAppState(normalizeAppState(nextState));
    });

    return () => subscription.remove();
  }, []);

  useEffect(() => {
    const stop = () => {
      try {
        player.pause();
        void player.seekTo(0).catch(() => {
          // Audio is intentionally best-effort and must never block trip actions.
        });
      } catch {
        // The urgent assignment remains actionable on an unavailable audio device.
      }
    };

    if (!shouldPlay) {
      stop();
      return stop;
    }

    let cancelled = false;
    const playAlert = async () => {
      try {
        await player.seekTo(0);
        if (!cancelled) {
          player.play();
        }
      } catch {
        // A missing native module or temporarily unavailable audio session must
        // not surface an error over the urgent assignment workflow.
      }
    };

    void (async () => {
      try {
        await setAudioModeAsync({
          interruptionMode: 'mixWithOthers',
          playsInSilentMode: false,
          shouldPlayInBackground: false,
        });
      } catch {
        // Keep the modal actionable if the platform cannot configure audio.
      }
    })();
    void playAlert();
    const timer = setInterval(() => void playAlert(), ALERT_REPEAT_MS);

    return () => {
      cancelled = true;
      clearInterval(timer);
      stop();
    };
  }, [player, shouldPlay, trip?.id]);

  return null;
}
