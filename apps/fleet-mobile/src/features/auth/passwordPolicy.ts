export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;

export interface PasswordValidation {
  hasMinimumLength: boolean;
  hasMaximumLength: boolean;
  passwordsMatch: boolean;
  isValid: boolean;
}

export const validateNewPassword = (
  password: string,
  confirmation: string,
): PasswordValidation => {
  const hasMinimumLength = password.length >= MIN_PASSWORD_LENGTH;
  const hasMaximumLength = password.length <= MAX_PASSWORD_LENGTH;
  const passwordsMatch = password.length > 0 && password === confirmation;

  return {
    hasMinimumLength,
    hasMaximumLength,
    passwordsMatch,
    isValid: hasMinimumLength && hasMaximumLength && passwordsMatch,
  };
};
