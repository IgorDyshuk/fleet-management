import { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';

import { colors } from '@/constants/theme';

interface AuthTextFieldProps
  extends Omit<TextInputProps, 'style' | 'secureTextEntry'> {
  label: string;
  error?: boolean;
  password?: boolean;
}

export function AuthTextField({
  label,
  error = false,
  password = false,
  ...inputProps
}: AuthTextFieldProps) {
  const [focused, setFocused] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);

  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View
        style={[
          styles.inputFrame,
          focused && styles.inputFrameFocused,
          error && styles.inputFrameError,
        ]}
      >
        <TextInput
          {...inputProps}
          onBlur={(event) => {
            setFocused(false);
            inputProps.onBlur?.(event);
          }}
          onFocus={(event) => {
            setFocused(true);
            inputProps.onFocus?.(event);
          }}
          placeholderTextColor={colors.textMuted}
          secureTextEntry={password && !passwordVisible}
          selectionColor={colors.primary}
          style={styles.input}
        />
        {password ? (
          <Pressable
            accessibilityLabel={
              passwordVisible ? 'Приховати пароль' : 'Показати пароль'
            }
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => setPasswordVisible((visible) => !visible)}
            style={({ pressed }) => [
              styles.visibilityButton,
              pressed && styles.visibilityButtonPressed,
            ]}
          >
            <Text style={styles.visibilityText}>
              {passwordVisible ? 'Сховати' : 'Показати'}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    gap: 7,
  },
  label: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  inputFrame: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 15,
    backgroundColor: colors.surface,
  },
  inputFrameFocused: {
    borderColor: colors.primary,
    borderWidth: 1.5,
  },
  inputFrameError: {
    borderColor: colors.danger,
  },
  input: {
    minWidth: 0,
    flex: 1,
    minHeight: 52,
    paddingHorizontal: 16,
    color: colors.text,
    fontSize: 16,
  },
  visibilityButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  visibilityButtonPressed: {
    opacity: 0.55,
  },
  visibilityText: {
    color: colors.primaryText,
    fontSize: 12,
    fontWeight: '800',
  },
});
