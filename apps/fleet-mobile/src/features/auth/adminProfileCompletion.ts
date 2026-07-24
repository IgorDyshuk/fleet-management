import type { CompleteAdminProfileInput } from '@project-fleet/api-client';
import type { AuthSessionUser, AuthUser } from '@project-fleet/shared';

import {
  isCompleteUkrainianPhone,
  normalizeUkrainianPhone,
} from '../../components/ukrainianPhone.ts';

export interface AdminProfileFormValues {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
}

export type AdminProfileField = keyof AdminProfileFormValues;

export type AdminProfileFieldErrors = Partial<
  Record<AdminProfileField, string>
>;

export interface AdminProfileValidationResult {
  errors: AdminProfileFieldErrors;
  input: CompleteAdminProfileInput;
  isValid: boolean;
}

const basicEmailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const isOnboardingAuthUser = (
  user: AuthSessionUser,
): user is AuthUser => 'profileCompleted' in user;

export const getAdminProfileInitialValues = (
  user: AuthSessionUser | null,
): AdminProfileFormValues => {
  if (!user || !isOnboardingAuthUser(user)) {
    return {
      firstName: '',
      lastName: '',
      phone: '',
      email: '',
    };
  }

  return {
    firstName: user.firstName ?? '',
    lastName: user.lastName ?? '',
    phone: user.phone ?? '',
    email: user.email ?? '',
  };
};

export const validateAdminProfileForm = (
  values: AdminProfileFormValues,
): AdminProfileValidationResult => {
  const firstName = values.firstName.trim();
  const lastName = values.lastName.trim();
  const phone = normalizeUkrainianPhone(values.phone);
  const email = values.email.trim().toLowerCase();
  const normalizedEmail = email || null;
  const errors: AdminProfileFieldErrors = {};

  if (!firstName) {
    errors.firstName = 'Вкажіть ім’я';
  }

  if (!lastName) {
    errors.lastName = 'Вкажіть прізвище';
  }

  if (!phone) {
    errors.phone = 'Вкажіть номер телефону';
  } else if (!isCompleteUkrainianPhone(phone)) {
    errors.phone = 'Вкажіть номер у форматі +380671234567';
  }

  if (normalizedEmail && !basicEmailPattern.test(normalizedEmail)) {
    errors.email = 'Вкажіть коректний email';
  }

  return {
    errors,
    input: {
      firstName,
      lastName,
      phone: phone ?? '',
      email: normalizedEmail,
    },
    isValid: Object.keys(errors).length === 0,
  };
};
