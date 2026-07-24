import { useState } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';

import { colors } from '@/constants/theme';

import {
  parseUkrainianPhoneInput,
  type UkrainianPhoneInputError,
  formatUkrainianPhone,
} from './ukrainianPhone';

export interface UkrainianPhoneInputProps
  extends Omit<TextInputProps, 'onChangeText' | 'style' | 'value'> {
  error?: boolean | string;
  label: string;
  onChangeText(value: string): void;
  onInvalidInput?(error: UkrainianPhoneInputError): void;
  value: string;
}

export function UkrainianPhoneInput({
  error = false,
  label,
  onBlur,
  onChangeText,
  onFocus,
  onInvalidInput,
  value,
  ...inputProps
}: UkrainianPhoneInputProps) {
  const [focused, setFocused] = useState(false);
  const fieldError = typeof error === 'string' ? error : undefined;

  return (
    <View style={styles.field}>
      <Text maxFontSizeMultiplier={1.15} style={styles.label}>
        {label}
      </Text>
      <View
        style={[
          styles.inputFrame,
          focused && styles.inputFrameFocused,
          Boolean(error) && styles.inputFrameError,
        ]}
      >
        <TextInput
          {...inputProps}
          accessibilityLabel={inputProps.accessibilityLabel ?? label}
          autoCapitalize={inputProps.autoCapitalize ?? 'none'}
          autoComplete={inputProps.autoComplete ?? 'tel'}
          autoCorrect={inputProps.autoCorrect ?? false}
          keyboardType={inputProps.keyboardType ?? 'phone-pad'}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          onChangeText={(nextValue) => {
            const parsed = parseUkrainianPhoneInput(nextValue);

            if (parsed.error === 'overflow') {
              onInvalidInput?.(parsed.error);
              return;
            }

            if (parsed.error) {
              onInvalidInput?.(parsed.error);
              onChangeText(nextValue);
              return;
            }

            onChangeText(parsed.canonicalValue);
          }}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.primary}
          style={styles.input}
          value={formatUkrainianPhone(value)}
        />
      </View>
      {fieldError ? (
        <Text accessibilityRole="alert" style={styles.errorText}>
          {fieldError}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    gap: 7,
  },
  label: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 17,
  },
  inputFrame: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: colors.borderInteractive,
    borderRadius: 16,
    backgroundColor: colors.surfaceMuted,
  },
  inputFrameFocused: {
    borderColor: colors.primary,
    borderWidth: 1.5,
  },
  inputFrameError: {
    borderColor: colors.dangerBorder,
    backgroundColor: colors.dangerSurface,
  },
  input: {
    minHeight: 48,
    color: colors.text,
    fontSize: 16,
    fontWeight: '600',
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  errorText: {
    color: colors.dangerStrong,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 16,
  },
});
