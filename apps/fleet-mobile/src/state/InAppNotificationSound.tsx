import {
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
} from 'expo-audio';
import { useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { useInAppSound } from './InAppSoundProvider';

const inAppNotificationAlert = require('../../assets/sounds/in-app-notification-alert.wav');

function isAppActive(appState: AppStateStatus | null) {
  return appState === 'active';
}

/** Plays one best-effort foreground alert for each notification shown by the shared queue. */
export function InAppNotificationSound({
  notificationId,
}: {
  notificationId: string | null;
}) {
  const player = useAudioPlayer(inAppNotificationAlert);
  const { isLoaded: isPlayerLoaded } = useAudioPlayerStatus(player);
  const { isReady, soundEnabled } = useInAppSound();
  const handledNotificationIdRef = useRef<string | null>(null);
  const [appState, setAppState] = useState(AppState.currentState);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', setAppState);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    const stop = () => {
      try {
        player.pause();
        void player.seekTo(0).catch(() => {
          // Foreground notifications remain usable when audio is unavailable.
        });
      } catch {
        // Audio is presentation-only and must never interrupt app workflows.
      }
    };

    if (!isReady || !isPlayerLoaded) {
      return undefined;
    }

    if (!notificationId || handledNotificationIdRef.current === notificationId) {
      return stop;
    }

    handledNotificationIdRef.current = notificationId;
    if (!soundEnabled || !isAppActive(appState)) {
      return stop;
    }

    let cancelled = false;
    void (async () => {
      try {
        await setAudioModeAsync({
          interruptionMode: 'duckOthers',
          playsInSilentMode: false,
          shouldPlayInBackground: false,
        });
      } catch {
        // Use the current audio session if the platform cannot reconfigure it.
      }

      // On Android, starting a player while the audio session is still being
      // configured can silently drop this short UI sound.  Configure first,
      // then seek and play in the same task.
      if (cancelled) return;
      try {
        await player.seekTo(0);
        if (!cancelled) player.play();
      } catch {
        // Do not show an error over the notification if playback is unavailable.
      }
    })();

    return () => {
      cancelled = true;
      stop();
    };
  }, [appState, isPlayerLoaded, isReady, notificationId, player, soundEnabled]);

  return null;
}
