import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  loadInAppSoundPreference,
  saveInAppSoundPreference,
} from '@/services/audio/inAppSoundPreference';

interface InAppSoundContextValue {
  isReady: boolean;
  soundEnabled: boolean;
  setSoundEnabled(enabled: boolean): void;
}

const InAppSoundContext = createContext<InAppSoundContextValue | null>(null);

export function InAppSoundProvider({ children }: { children: ReactNode }) {
  const [isReady, setIsReady] = useState(false);
  const [soundEnabled, setSoundEnabledState] = useState(true);
  const saveChainRef = useRef(Promise.resolve());

  useEffect(() => {
    let cancelled = false;

    void loadInAppSoundPreference().then((enabled) => {
      if (!cancelled) {
        setSoundEnabledState(enabled);
        setIsReady(true);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const setSoundEnabled = useCallback((enabled: boolean) => {
    setSoundEnabledState(enabled);
    saveChainRef.current = saveChainRef.current
      .catch(() => undefined)
      .then(() => saveInAppSoundPreference(enabled));
  }, []);

  const value = useMemo(
    () => ({ isReady, setSoundEnabled, soundEnabled }),
    [isReady, setSoundEnabled, soundEnabled],
  );

  return (
    <InAppSoundContext.Provider value={value}>
      {children}
    </InAppSoundContext.Provider>
  );
}

export function useInAppSound() {
  const value = useContext(InAppSoundContext);
  if (!value) {
    throw new Error('useInAppSound must be used inside InAppSoundProvider.');
  }
  return value;
}
