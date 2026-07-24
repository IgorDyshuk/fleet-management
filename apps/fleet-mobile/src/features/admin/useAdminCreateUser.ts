import { useCallback, useMemo, useRef, useState } from 'react';

import {
  AdminUsersActionError,
  type AdminCreatableRole,
  type AdminUserDetail,
  type AdminUsersService,
  adminUserRoleLabels,
  normalizeAdminUserEmail,
  normalizeAdminUserFullName,
  normalizeAdminUserPhone,
  validateAdminUserDataInput,
} from './adminUsersModel';
import { normalizeApiError } from '@/services/api/normalizeApiError';
import { useAppError } from '@/state/AppErrorProvider';

export interface AdminCreateUserForm {
  email: string;
  fullName: string;
  phone: string;
  role: AdminCreatableRole | null;
}

export interface AdminCreateUserFieldErrors {
  contact?: string;
  email?: string;
  fullName?: string;
  phone?: string;
  role?: string;
}

export interface AdminCreateUserSubmitError {
  actionLabel?: string;
  field?: keyof AdminCreateUserFieldErrors;
  message: string;
  type:
    | 'duplicate_email'
    | 'duplicate_phone'
    | 'forbidden_role'
    | 'service'
    | 'validation';
}

export interface AdminCreateUserSuccess {
  loginLabel: string;
  temporaryPassword: string;
  user: AdminUserDetail;
}

export interface UseAdminCreateUserResult {
  canSubmit: boolean;
  clearSubmitError(): void;
  clearSuccess(): void;
  fieldErrors: AdminCreateUserFieldErrors;
  form: AdminCreateUserForm;
  hasDraft: boolean;
  isCreating: boolean;
  roleOptions: readonly { label: string; value: AdminCreatableRole }[];
  setEmail(value: string): void;
  setFullName(value: string): void;
  setPhone(value: string): void;
  setRole(value: AdminCreatableRole): void;
  submit(): Promise<AdminCreateUserSuccess | null>;
  submitError: AdminCreateUserSubmitError | null;
  success: AdminCreateUserSuccess | null;
}

export const adminCreatableRoleOptions = [
  { label: adminUserRoleLabels.driver, value: 'driver' },
  { label: adminUserRoleLabels.logist, value: 'logist' },
  { label: adminUserRoleLabels.dispatcher, value: 'dispatcher' },
] as const satisfies readonly { label: string; value: AdminCreatableRole }[];

const emptyForm: AdminCreateUserForm = {
  email: '',
  fullName: '',
  phone: '',
  role: null,
};

const toInput = (form: AdminCreateUserForm) => ({
  email: normalizeAdminUserEmail(form.email),
  fullName: normalizeAdminUserFullName(form.fullName),
  phone: normalizeAdminUserPhone(form.phone),
});

const getFieldErrors = (form: AdminCreateUserForm) => {
  const validation = validateAdminUserDataInput(toInput(form));
  const errors: AdminCreateUserFieldErrors = {};

  if (validation.errors.fullName) {
    errors.fullName = 'Вкажіть ім’я та прізвище';
  }

  if (!form.role) {
    errors.role = 'Оберіть роль користувача';
  }

  if (validation.errors.phone) {
    errors.phone = 'Вкажіть коректний номер телефону';
  }

  if (validation.errors.email) {
    errors.email = 'Вкажіть коректний email';
  }

  if (validation.errors.contactRequired) {
    errors.contact = 'Вкажіть номер телефону для входу';
  }

  return errors;
};

const hasFieldErrors = (errors: AdminCreateUserFieldErrors) =>
  Boolean(
    errors.contact ||
      errors.email ||
      errors.fullName ||
      errors.phone ||
      errors.role,
  );

const getLoginLabel = (user: AdminUserDetail) => {
  if (user.phone && user.email) {
    return `${user.phone} / ${user.email}`;
  }

  return user.phone ?? user.email ?? 'Логін не вказано';
};

const getSubmitError = (error: unknown): AdminCreateUserSubmitError => {
  if (error instanceof AdminUsersActionError) {
    if (error.code === 'USER_PHONE_ALREADY_EXISTS') {
      return {
        field: 'phone',
        message: 'Користувач із таким номером уже існує',
        type: 'duplicate_phone',
      };
    }

    if (error.code === 'USER_EMAIL_ALREADY_EXISTS') {
      return {
        field: 'email',
        message: 'Користувач із таким email уже існує',
        type: 'duplicate_email',
      };
    }

    if (error.code === 'FORBIDDEN_ROLE') {
      return {
        field: 'role',
        message: 'Оберіть роль користувача',
        type: 'forbidden_role',
      };
    }

    if (error.code === 'VALIDATION_ERROR') {
      return {
        message: 'Не вдалося створити користувача',
        type: 'validation',
      };
    }
  }

  return {
    actionLabel: 'Спробувати ще раз',
    message: 'Не вдалося створити користувача',
    type: 'service',
  };
};

export function useAdminCreateUser(
  service: AdminUsersService,
): UseAdminCreateUserResult {
  const { reportError } = useAppError();
  const [form, setForm] = useState<AdminCreateUserForm>(emptyForm);
  const [isCreating, setIsCreating] = useState(false);
  const [submitError, setSubmitError] =
    useState<AdminCreateUserSubmitError | null>(null);
  const [success, setSuccess] = useState<AdminCreateUserSuccess | null>(null);
  const isCreatingRef = useRef(false);

  const normalizedInput = useMemo(() => toInput(form), [form]);
  const fieldErrors = useMemo(() => getFieldErrors(form), [form]);
  const hasDraft = Boolean(
    normalizeAdminUserFullName(form.fullName) ||
      normalizeAdminUserPhone(form.phone) ||
      normalizeAdminUserEmail(form.email) ||
      form.role,
  );
  const hasBlockingSubmitError = Boolean(submitError?.field);
  const canSubmit =
    !isCreating &&
    !hasFieldErrors(fieldErrors) &&
    !hasBlockingSubmitError &&
    Boolean(form.role);

  const submit = useCallback(async () => {
    if (!canSubmit || !form.role || isCreatingRef.current) {
      return null;
    }

    isCreatingRef.current = true;
    setIsCreating(true);
    setSubmitError(null);

    try {
      const result = await service.createUser({
        ...normalizedInput,
        role: form.role,
      });
      const nextSuccess = {
        loginLabel: getLoginLabel(result.user),
        temporaryPassword: result.temporaryPassword,
        user: result.user,
      };

      setSuccess(nextSuccess);
      return nextSuccess;
    } catch (error) {
      reportError(normalizeApiError(error));
      setSubmitError(getSubmitError(error));
      return null;
    } finally {
      isCreatingRef.current = false;
      setIsCreating(false);
    }
  }, [canSubmit, form.role, normalizedInput, reportError, service]);

  return useMemo(
    () => ({
      canSubmit,
      clearSubmitError: () => setSubmitError(null),
      clearSuccess: () => setSuccess(null),
      fieldErrors,
      form,
      hasDraft,
      isCreating,
      roleOptions: adminCreatableRoleOptions,
      setEmail: (email: string) => {
        setSubmitError(null);
        setForm((current) => ({ ...current, email }));
      },
      setFullName: (fullName: string) => {
        setSubmitError(null);
        setForm((current) => ({ ...current, fullName }));
      },
      setPhone: (phone: string) => {
        setSubmitError(null);
        setForm((current) => ({ ...current, phone }));
      },
      setRole: (role: AdminCreatableRole) => {
        setSubmitError(null);
        setForm((current) => ({ ...current, role }));
      },
      submit,
      submitError,
      success,
    }),
    [
      canSubmit,
      fieldErrors,
      form,
      hasDraft,
      isCreating,
      submit,
      submitError,
      success,
    ],
  );
}
