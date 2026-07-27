import { useCallback, useMemo, useRef, useState } from 'react';

import { ApiError } from '@project-fleet/api-client';

import { normalizeApiError } from '@/services/api/normalizeApiError';
import { useAppError } from '@/state/AppErrorProvider';

import {
  type AdminVehiclesService,
  type CreateVehicleInput,
  type VehicleCapacity,
  type VehicleDto,
  normalizeVehicleName,
  normalizeVehicleRegistrationNumber,
} from './adminVehiclesModel';

export interface AdminCreateVehicleForm {
  capacity: VehicleCapacity;
  name: string;
  registrationNumber: string;
}

export interface AdminCreateVehicleFieldErrors {
  capacity?: string;
  name?: string;
  registrationNumber?: string;
}

export interface AdminCreateVehicleSubmitError {
  actionLabel?: string;
  field?: keyof AdminCreateVehicleFieldErrors;
  message: string;
  type: 'duplicate_registration' | 'service' | 'validation';
}

export interface UseAdminCreateVehicleResult {
  clearSubmitError(): void;
  fieldErrors: AdminCreateVehicleFieldErrors;
  form: AdminCreateVehicleForm;
  hasDraft: boolean;
  isCreating: boolean;
  capacityOptions: readonly { label: string; value: VehicleCapacity }[];
  setCapacity(value: VehicleCapacity): void;
  setName(value: string): void;
  setRegistrationNumber(value: string): void;
  submit(): Promise<VehicleDto | null>;
  submitError: AdminCreateVehicleSubmitError | null;
  submitAttempted: boolean;
}

export const adminVehicleCapacityOptions = [
  { label: 'Стандартний', value: 'standard' },
  { label: 'XL', value: 'xl' },
] as const satisfies readonly { label: string; value: VehicleCapacity }[];

const emptyForm: AdminCreateVehicleForm = {
  capacity: 'standard',
  name: '',
  registrationNumber: '',
};

const isVehicleCapacity = (value: unknown): value is VehicleCapacity =>
  value === 'standard' || value === 'xl';

export const toCreateVehicleInput = (
  form: AdminCreateVehicleForm,
): CreateVehicleInput => ({
  capacity: form.capacity,
  name: normalizeVehicleName(form.name),
  registrationNumber: normalizeVehicleRegistrationNumber(
    form.registrationNumber.replace(/[\r\n]+/g, ' '),
  ),
});

export const getAdminCreateVehicleFieldErrors = (
  form: AdminCreateVehicleForm,
) => {
  const input = toCreateVehicleInput(form);
  const errors: AdminCreateVehicleFieldErrors = {};

  if (!input.name) {
    errors.name = 'Вкажіть назву борта';
  }

  if (!input.registrationNumber) {
    errors.registrationNumber = 'Вкажіть державний номер';
  }

  if (!isVehicleCapacity(input.capacity)) {
    errors.capacity = 'Оберіть габарит борта';
  }

  return errors;
};

const hasFieldErrors = (errors: AdminCreateVehicleFieldErrors) =>
  Boolean(errors.capacity || errors.name || errors.registrationNumber);

const createIdempotencyKey = () =>
  ['mobile-admin-vehicle', 'create', Date.now(), Math.random().toString(36).slice(2)].join(
    ':',
  );

const isApiErrorCode = (error: unknown, code: string) =>
  error instanceof ApiError
    ? error.code === code
    : typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === code;

const getSubmitError = (error: unknown): AdminCreateVehicleSubmitError => {
  if (isApiErrorCode(error, 'VEHICLE_REGISTRATION_NUMBER_ALREADY_EXISTS')) {
    return {
      field: 'registrationNumber',
      message: 'Борт із таким державним номером уже існує',
      type: 'duplicate_registration',
    };
  }

  if (isApiErrorCode(error, 'VALIDATION_ERROR')) {
    return {
      message: 'Не вдалося додати борт. Перевірте введені дані.',
      type: 'validation',
    };
  }

  return {
    actionLabel: 'Спробувати ще раз',
    message: 'Не вдалося додати борт. Спробуйте ще раз.',
    type: 'service',
  };
};

export function useAdminCreateVehicle(
  service: AdminVehiclesService,
): UseAdminCreateVehicleResult {
  const { reportError } = useAppError();
  const [form, setForm] = useState<AdminCreateVehicleForm>(emptyForm);
  const [isCreating, setIsCreating] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [submitError, setSubmitError] =
    useState<AdminCreateVehicleSubmitError | null>(null);
  const isCreatingRef = useRef(false);

  const normalizedInput = useMemo(() => toCreateVehicleInput(form), [form]);
  const fieldErrors = useMemo(
    () => getAdminCreateVehicleFieldErrors(form),
    [form],
  );
  const hasDraft = Boolean(
    normalizedInput.name ||
      normalizedInput.registrationNumber ||
      form.capacity !== emptyForm.capacity,
  );

  const submit = useCallback(async () => {
    setSubmitAttempted(true);

    if (isCreatingRef.current) {
      return null;
    }

    if (hasFieldErrors(fieldErrors)) {
      return null;
    }

    const idempotencyKey = createIdempotencyKey();

    isCreatingRef.current = true;
    setIsCreating(true);
    setSubmitError(null);

    try {
      return await service.createVehicle(normalizedInput, { idempotencyKey });
    } catch (error) {
      reportError(normalizeApiError(error));
      setSubmitError(getSubmitError(error));
      return null;
    } finally {
      isCreatingRef.current = false;
      setIsCreating(false);
    }
  }, [fieldErrors, normalizedInput, reportError, service]);

  return useMemo(
    () => ({
      clearSubmitError: () => setSubmitError(null),
      fieldErrors,
      form,
      hasDraft,
      isCreating,
      capacityOptions: adminVehicleCapacityOptions,
      setCapacity: (capacity: VehicleCapacity) => {
        setSubmitError(null);
        setForm((current) => ({ ...current, capacity }));
      },
      setName: (name: string) => {
        setSubmitError(null);
        setForm((current) => ({ ...current, name }));
      },
      setRegistrationNumber: (registrationNumber: string) => {
        setSubmitError(null);
        setForm((current) => ({
          ...current,
          registrationNumber: registrationNumber.replace(/[\r\n]+/g, ' '),
        }));
      },
      submit,
      submitAttempted,
      submitError,
    }),
    [
      fieldErrors,
      form,
      hasDraft,
      isCreating,
      submit,
      submitAttempted,
      submitError,
    ],
  );
}
