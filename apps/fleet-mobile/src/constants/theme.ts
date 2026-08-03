import type { ViewStyle } from 'react-native';

/**
 * Project Fleet visual system — Variant A, "clear contrast".
 *
 * Screens use a cool canvas, pure-white surfaces and explicit borders so
 * neighbouring blocks remain easy to scan in daylight and while moving.
 */
export const colors = {
  canvas: '#EDF2F6',
  surface: '#FFFFFF',
  surfaceMuted: '#F5F8FA',
  surfaceSubtle: '#F8FAFC',
  border: '#C9D5DF',
  borderSubtle: '#DCE5EC',
  borderStrong: '#AEBFCB',
  borderInteractive: '#768C9D',
  divider: '#D9E2E9',

  text: '#142A3C',
  textSecondary: '#50677A',
  textMuted: '#566879',

  primary: '#173C5E',
  primaryElevated: '#285575',
  primaryMetric: '#244E70',
  primarySoft: '#DDE8F1',
  primarySofter: '#EAF2F7',
  primaryText: '#315B83',
  onPrimary: '#FFFFFF',
  onPrimaryMuted: '#D8E5F0',
  onPrimarySubtle: '#C7D9E5',

  success: '#267354',
  successStrong: '#1D6548',
  successSoft: '#E3F3EA',
  successDot: '#2D8A63',
  successOnPrimary: '#BEEBD2',

  info: '#1E70CF',
  infoSoft: '#E7F0FF',
  infoSofter: '#EAF3FF',

  vipSoft: '#F0E9FF',
  vipText: '#6741A5',

  warning: '#7B612B',
  warningSoft: '#FFF3D9',
  warningAccent: '#E99116',
  warningAccentSoft: '#FFF3E1',
  attentionAccent: '#C65A12',
  attentionAccentSoft: '#FFF0E5',

  danger: '#B23A34',
  dangerStrong: '#7B2E2A',
  dangerSoft: '#F9E6E4',
  dangerSurface: '#FFF7F6',
  dangerBorder: '#E5AAA6',

  routeDestination: '#C45E3C',
  disabled: '#E1E8ED',
  shadow: '#102A3D',
  backdrop: 'rgba(10, 24, 36, 0.56)',
} as const;

export const shadows = {
  card: {
    shadowColor: colors.shadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  } satisfies ViewStyle,
  floating: {
    shadowColor: colors.shadow,
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    elevation: 8,
  } satisfies ViewStyle,
  alert: {
    shadowColor: colors.dangerStrong,
    shadowOffset: { width: 0, height: 7 },
    shadowOpacity: 0.18,
    shadowRadius: 13,
    elevation: 12,
  } satisfies ViewStyle,
} as const;
