import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  AdminUsersActionError,
  type AdminUserDetail,
  type AdminUsersService,
  type UpdateAdminUserDataInput,
  adminUserRoleLabels,
  normalizeAdminUserEmail,
  normalizeAdminUserFullName,
  normalizeAdminUserPhone,
  validateAdminUserDataInput,
} from './adminUsersModel';
import { normalizeApiError } from '@/services/api/normalizeApiError';
import { useAppError } from '@/state/AppErrorProvider';

export type AdminEditUserStatus =
  | 'error'
  | 'loading'
  | 'not_found'
  | 'refreshing'
  | 'success';

export interface AdminEditUserForm {
  email: string;
  fullName: string;
  phone: string;
}

export interface AdminEditUserFieldErrors {
  contact?: string;
  email?: string;
  fullName?: string;
  phone?: string;
}

export interface AdminEditUserSubmitError {
  actionLabel?: string;
  field?: keyof AdminEditUserFieldErrors;
  message: string;
  type:
    | 'duplicate_email'
    | 'duplicate_phone'
    | 'not_found'
    | 'service'
    | 'validation'
    | 'version_conflict';
}

export interface UseAdminEditUserResult {
  canSubmit: boolean;
  clearSubmitError(): void;
  fieldErrors: AdminEditUserFieldErrors;
  form: AdminEditUserForm;
  hasChanges: boolean;
  isSaving: boolean;
  refresh(): Promise<void>;
  setEmail(value: string): void;
  setFullName(value: string): void;
  setPhone(value: string): void;
  status: AdminEditUserStatus;
  submit(): Promise<AdminUserDetail | null>;
  submitError: AdminEditUserSubmitError | null;
  user: AdminUserDetail | null;
}

const createFormFromUser = (user: AdminUserDetail): AdminEditUserForm => ({
  email: user.email ?? '',
  fullName: user.fullName,
  phone: user.phone ?? '',
});

const toInput = (form: AdminEditUserForm): UpdateAdminUserDataInput => ({
  email: normalizeAdminUserEmail(form.email),
  fullName: normalizeAdminUserFullName(form.fullName),
  phone: normalizeAdminUserPhone(form.phone),
});

const getFieldErrors = (form: AdminEditUserForm): AdminEditUserFieldErrors => {
  const validation = validateAdminUserDataInput(toInput(form));
  const errors: AdminEditUserFieldErrors = {};

  if (validation.errors.fullName) {
    errors.fullName = 'Вкажіть ім’я та прізвище';
  }

  if (validation.errors.phone) {
    errors.phone = 'Вкажіть коректний номер телефону';
  }

  if (validation.errors.email) {
    errors.email = 'Вкажіть коректний email';
  }

  if (validation.errors.contactRequired) {
    errors.contact = 'Номер телефону є обов’язковим для входу';
  }

  return errors;
};

const hasFieldErrors = (errors: AdminEditUserFieldErrors) =>
  Boolean(errors.contact || errors.email || errors.fullName || errors.phone);

const areInputsEqual = (
  left: UpdateAdminUserDataInput,
  right: UpdateAdminUserDataInput,
) =>
  left.email === right.email &&
  left.fullName === right.fullName &&
  left.phone === right.phone;

const getSubmitError = (error: unknown): AdminEditUserSubmitError => {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? error.code
      : undefined;

  if (code === 'VERSION_CONFLICT') {
    return {
      actionLabel: 'Оновити дані',
      message:
        'Дані користувача вже змінено. Актуальні дані завантажено повторно.',
      type: 'version_conflict',
    };
  }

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

    if (error.code === 'VERSION_CONFLICT') {
      return {
        actionLabel: 'Оновити дані',
        message:
          'Дані користувача вже змінено. Оновіть сторінку та повторіть спробу.',
        type: 'version_conflict',
      };
    }

    if (error.code === 'USER_NOT_FOUND') {
      return {
        actionLabel: 'Оновити дані',
        message: 'Користувача не знайдено',
        type: 'not_found',
      };
    }

    if (error.code === 'VALIDATION_ERROR') {
      return {
        message: 'Не вдалося зберегти зміни',
        type: 'validation',
      };
    }
  }

  return {
    actionLabel: 'Спробувати ще раз',
    message: 'Не вдалося зберегти зміни',
    type: 'service',
  };
};

export function useAdminEditUser(
  userId: string,
  service: AdminUsersService,
): UseAdminEditUserResult {
  const { reportError } = useAppError();
  const [form, setForm] = useState<AdminEditUserForm>({
    email: '',
    fullName: '',
    phone: '',
  });
  const [initialInput, setInitialInput] =
    useState<UpdateAdminUserDataInput | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [status, setStatus] = useState<AdminEditUserStatus>('loading');
  const [submitError, setSubmitError] =
    useState<AdminEditUserSubmitError | null>(null);
  const [user, setUser] = useState<AdminUserDetail | null>(null);
  const isSavingRef = useRef(false);

  const loadUser = useCallback(
    async (mode: 'loading' | 'refreshing') => {
      setStatus(mode);
      setSubmitError(null);

      try {
        const nextUser = await service.getUserById(userId);

        if (!nextUser) {
          setUser(null);
          setInitialInput(null);
          setStatus('not_found');
          return;
        }

        const nextForm = createFormFromUser(nextUser);

        setUser(nextUser);
        setForm(nextForm);
        setInitialInput(toInput(nextForm));
        setStatus('success');
      } catch {
        setStatus('error');
      }
    },
    [service, userId],
  );

  useEffect(() => {
    let isCancelled = false;

    const loadInitialUser = async () => {
      setStatus('loading');
      setSubmitError(null);

      try {
        const nextUser = await service.getUserById(userId);

        if (isCancelled) {
          return;
        }

        if (!nextUser) {
          setUser(null);
          setInitialInput(null);
          setStatus('not_found');
          return;
        }

        const nextForm = createFormFromUser(nextUser);

        setUser(nextUser);
        setForm(nextForm);
        setInitialInput(toInput(nextForm));
        setStatus('success');
      } catch {
        if (!isCancelled) {
          setStatus('error');
        }
      }
    };

    void loadInitialUser();

    return () => {
      isCancelled = true;
    };
  }, [service, userId]);

  const currentInput = useMemo(() => toInput(form), [form]);
  const fieldErrors = useMemo(() => getFieldErrors(form), [form]);
  const hasChanges = initialInput ? !areInputsEqual(currentInput, initialInput) : false;
  const hasBlockingSubmitError = Boolean(
    submitError?.field ||
      submitError?.type === 'not_found' ||
      submitError?.type === 'version_conflict',
  );
  const canSubmit =
    status === 'success' &&
    hasChanges &&
    !hasFieldErrors(fieldErrors) &&
    !hasBlockingSubmitError &&
    !isSaving;

  const refresh = useCallback(() => loadUser('refreshing'), [loadUser]);

  const submit = useCallback(async () => {
    if (!canSubmit || !user || isSavingRef.current) {
      return null;
    }

    isSavingRef.current = true;
    setIsSaving(true);
    setSubmitError(null);

    try {
      const updatedUser = await service.updateUserData(userId, {
        ...currentInput,
        expectedVersion: user.version,
      });
      const updatedForm = createFormFromUser(updatedUser);

      setUser(updatedUser);
      setForm(updatedForm);
      setInitialInput(toInput(updatedForm));
      setStatus('success');
      return updatedUser;
    } catch (error) {
      reportError(normalizeApiError(error));
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'VERSION_CONFLICT'
      ) {
        await loadUser('refreshing');
      }
      setSubmitError(getSubmitError(error));
      return null;
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  }, [canSubmit, currentInput, loadUser, reportError, service, user, userId]);

  return useMemo(
    () => ({
      canSubmit,
      clearSubmitError: () => setSubmitError(null),
      fieldErrors,
      form,
      hasChanges,
      isSaving,
      refresh,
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
      status,
      submit,
      submitError,
      user,
    }),
    [
      canSubmit,
      fieldErrors,
      form,
      hasChanges,
      isSaving,
      refresh,
      status,
      submit,
      submitError,
      user,
    ],
  );
}

export const formatAdminEditUserRole = (user: AdminUserDetail) =>
  adminUserRoleLabels[user.role];
