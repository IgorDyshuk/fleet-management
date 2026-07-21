import { Easing } from 'react-native-reanimated';

export const APP_PAGE_TRANSITION_DURATION_MS = 360;
export const APP_PAGE_TRANSITION_EASING = Easing.bezier(0.22, 1, 0.36, 1);

export const APP_SCREEN_TRANSITION_OPTIONS = {
  animation: 'ios_from_right',
  gestureDirection: 'horizontal',
  gestureEnabled: true,
} as const;
