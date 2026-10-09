import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { colors } from '@/constants/theme';

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

interface ActionButtonProps {
  children: string;
  onPress(): void;
  accessibilityLabel?: string;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
}

export function ActionButton({
  children,
  onPress,
  accessibilityLabel,
  variant = 'primary',
  disabled = false,
  loading = false,
}: ActionButtonProps) {
  const isDisabled = disabled || loading;
  const resolvedAccessibilityLabel = accessibilityLabel ?? children;

  return (
    <Pressable
      accessibilityLabel={resolvedAccessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        styles[variant],
        pressed && !isDisabled && styles.pressed,
        isDisabled && styles.disabled,
      ]}
    >
      {loading ? (
        <ActivityIndicator
          color={
            variant === 'secondary' || variant === 'ghost'
              ? colors.primary
              : colors.onPrimary
          }
        />
      ) : (
        <Text
          style={[
            styles.label,
            (variant === 'secondary' || variant === 'ghost') && styles.darkLabel,
          ]}
        >
          {children}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    paddingHorizontal: 18,
  },
  primary: {
    backgroundColor: colors.primary,
  },
  secondary: {
    borderWidth: 1,
    borderColor: colors.borderInteractive,
    backgroundColor: colors.surface,
  },
  danger: {
    backgroundColor: colors.danger,
  },
  ghost: {
    borderWidth: 1,
    borderColor: colors.borderInteractive,
    backgroundColor: colors.surfaceMuted,
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.99 }],
  },
  disabled: {
    opacity: 0.48,
  },
  label: {
    color: colors.onPrimary,
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  darkLabel: {
    color: colors.primary,
  },
});
