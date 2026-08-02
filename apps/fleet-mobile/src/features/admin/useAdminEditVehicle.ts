import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { ApiError } from '@project-fleet/api-client';

import { normalizeApiError } from '@/services/api/normalizeApiError';
import { useAppError } from '@/state/AppErrorProvider';

import {
  type AdminVehiclesService,
  type UpdateVehicleInput,
  type VehicleDto,
  type VehicleServiceClass,
  formatVehicleRegistrationNumberInput,
  normalizeVehicleName,
  normalizeVehicleRegistrationNumber,
} from './adminVehiclesModel';
import { adminVehicleServiceClassOptions } from './useAdminCreateVehicle';

export type AdminEditVehicleStatus =
  | 'error'
  | 'loading'
  | 'not_found'
  | 'refreshing'
  | 'success';

export interface AdminEditVehicleForm {
  name: string;
  registrationNumber: string;
  serviceClass: VehicleServiceClass;
}

export interface AdminEditVehicleFieldErrors {
  name?: string;
  registrationNumber?: string;
  serviceClass?: string;
}

export interface AdminEditVehicleSubmitError {
  actionLabel?: string;
  field?: keyof AdminEditVehicleFieldErrors;
  message: string;
  type:
    | 'ambiguous'
    | 'duplicate_registration'
    | 'not_found'
    | 'service'
    | 'validation'
    | 'version_conflict';
}

export interface UseAdminEditVehicleResult {
  canSubmit: boolean;
  clearSubmitError(): void;
  fieldErrors: AdminEditVehicleFieldErrors;
  form: AdminEditVehicleForm;
  hasChanges: boolean;
  isSaving: boolean;
  refresh(): Promise<void>;
  serviceClassOptions: readonly { label: string; value: VehicleServiceClass }[];
  setName(value: string): void;
  setRegistrationNumber(value: string): void;
  setServiceClass(value: VehicleServiceClass): void;
  status: AdminEditVehicleStatus;
  submit(): Promise<VehicleDto | null>;
  submitError: AdminEditVehicleSubmitError | null;
  vehicle: VehicleDto | null;
}

const isVehicleServiceClass = (value: unknown): value is VehicleServiceClass =>
  value === 'standard' || value === 'vip';

const createFormFromVehicle = (vehicle: VehicleDto): AdminEditVehicleForm => ({
  name: vehicle.name,
  registrationNumber: vehicle.registrationNumber,
  serviceClass: vehicle.serviceClass,
});

const toEditableVehicleInput = (
  form: AdminEditVehicleForm,
): Omit<UpdateVehicleInput, 'expectedVersion'> => ({
  name: normalizeVehicleName(form.name),
  registrationNumber: normalizeVehicleRegistrationNumber(
    form.registrationNumber.replace(/[\r\n]+/g, ' '),
  ),
  serviceClass: form.serviceClass,
});

const areEditableInputsEqual = (
  left: Omit<UpdateVehicleInput, 'expectedVersion'>,
  right: Omit<UpdateVehicleInput, 'expectedVersion'>,
) =>
  left.name === right.name &&
  left.registrationNumber === right.registrationNumber &&
  left.serviceClass === right.serviceClass;

const getFieldErrors = (
  form: AdminEditVehicleForm,
): AdminEditVehicleFieldErrors => {
  const input = toEditableVehicleInput(form);
  const errors: AdminEditVehicleFieldErrors = {};

  if (!input.name) {
    errors.name = 'Вкажіть назву борта';
  }

  if (!input.registrationNumber) {
    errors.registrationNumber = 'Вкажіть державний номер';
  }

  if (!isVehicleServiceClass(input.serviceClass)) {
    errors.serviceClass = 'Оберіть клас борта';
  }

  return errors;
};

const hasFieldErrors = (errors: AdminEditVehicleFieldErrors) =>
  Boolean(errors.name || errors.registrationNumber || errors.serviceClass);

const createIdempotencyKey = (vehicleId: string) =>
  [
    'mobile-admin-vehicle',
    'edit',
    vehicleId,
    Date.now(),
    Math.random().toString(36).slice(2),
  ].join(':');

const isApiErrorCode = (error: unknown, code: string) =>
  error instanceof ApiError
    ? error.code === code
    : typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === code;

const isNotFoundError = (error: unknown) =>
  error instanceof ApiError
    ? error.code === 'VEHICLE_NOT_FOUND' || error.kind === 'not_found'
    : isApiErrorCode(error, 'VEHICLE_NOT_FOUND');

const isPotentiallyAmbiguousMutationError = (error: ApiError) =>
  error.kind === 'network' ||
  error.kind === 'timeout' ||
  error.kind === 'server' ||
  error.kind === 'invalid_response' ||
  error.kind === 'unknown';

const getSubmitError = (error: unknown): AdminEditVehicleSubmitError => {
  if (isApiErrorCode(error, 'VEHICLE_REGISTRATION_NUMBER_ALREADY_EXISTS')) {
    return {
      field: 'registrationNumber',
      message: 'Борт із таким державним номером уже існує',
      type: 'duplicate_registration',
    };
  }

  if (isApiErrorCode(error, 'VERSION_CONFLICT')) {
    return {
      actionLabel: 'Оновити дані',
      message:
        'Дані борта вже змінилися. Перевірте актуальну інформацію та повторіть збереження.',
      type: 'version_conflict',
    };
  }

  if (isNotFoundError(error)) {
    return {
      actionLabel: 'Повернутися до списку',
      message: 'Борт не знайдено',
      type: 'not_found',
    };
  }

  if (isApiErrorCode(error, 'VALIDATION_ERROR')) {
    return {
      message: 'Не вдалося зберегти зміни. Перевірте введені дані.',
      type: 'validation',
    };
  }

  return {
    actionLabel: 'Спробувати ще раз',
    message: 'Не вдалося зберегти зміни. Спробуйте ще раз.',
    type: 'service',
  };
};

export function useAdminEditVehicle(
  vehicleId: string,
  service: AdminVehiclesService,
): UseAdminEditVehicleResult {
  const { reportError } = useAppError();
  const [form, setForm] = useState<AdminEditVehicleForm>({
    name: '',
    registrationNumber: '',
    serviceClass: 'standard',
  });
  const [initialInput, setInitialInput] =
    useState<Omit<UpdateVehicleInput, 'expectedVersion'> | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [status, setStatus] = useState<AdminEditVehicleStatus>('loading');
  const [submitError, setSubmitError] =
    useState<AdminEditVehicleSubmitError | null>(null);
  const [vehicle, setVehicle] = useState<VehicleDto | null>(null);
  const isSavingRef = useRef(false);

  const loadVehicle = useCallback(
    async (mode: 'loading' | 'refreshing') => {
      setStatus(mode);
      setSubmitError(null);

      try {
        const nextVehicle = await service.getVehicle(vehicleId);
        const nextForm = createFormFromVehicle(nextVehicle);

        setVehicle(nextVehicle);
        setForm(nextForm);
        setInitialInput(toEditableVehicleInput(nextForm));
        setStatus('success');
      } catch (error) {
        reportError(normalizeApiError(error));
        setVehicle(mode === 'loading' ? null : vehicle);
        setStatus(isNotFoundError(error) ? 'not_found' : 'error');
      }
    },
    [reportError, service, vehicle, vehicleId],
  );

  useEffect(() => {
    let isCancelled = false;

    const loadInitialVehicle = async () => {
      setStatus('loading');
      setSubmitError(null);

      try {
        const nextVehicle = await service.getVehicle(vehicleId);

        if (isCancelled) {
          return;
        }

        const nextForm = createFormFromVehicle(nextVehicle);

        setVehicle(nextVehicle);
        setForm(nextForm);
        setInitialInput(toEditableVehicleInput(nextForm));
        setStatus('success');
      } catch (error) {
        if (isCancelled) {
          return;
        }

        reportError(normalizeApiError(error));
        setVehicle(null);
        setInitialInput(null);
        setStatus(isNotFoundError(error) ? 'not_found' : 'error');
      }
    };

    void loadInitialVehicle();

    return () => {
      isCancelled = true;
    };
  }, [reportError, service, vehicleId]);

  const currentInput = useMemo(() => toEditableVehicleInput(form), [form]);
  const fieldErrors = useMemo(() => getFieldErrors(form), [form]);
  const hasChanges = initialInput
    ? !areEditableInputsEqual(currentInput, initialInput)
    : false;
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

  const refresh = useCallback(() => loadVehicle('refreshing'), [loadVehicle]);

  const submit = useCallback(async () => {
    if (!canSubmit || !vehicle || isSavingRef.current) {
      return null;
    }

    const desiredInput = currentInput;
    const idempotencyKey = createIdempotencyKey(vehicle.id);

    isSavingRef.current = true;
    setIsSaving(true);
    setSubmitError(null);

    try {
      const updatedVehicle = await service.updateVehicle(
        vehicle.id,
        {
          ...desiredInput,
          expectedVersion: vehicle.version,
        },
        { idempotencyKey },
      );
      const updatedForm = createFormFromVehicle(updatedVehicle);

      setVehicle(updatedVehicle);
      setForm(updatedForm);
      setInitialInput(toEditableVehicleInput(updatedForm));
      setStatus('success');
      return updatedVehicle;
    } catch (error) {
      const normalizedError = normalizeApiError(error);

      if (isApiErrorCode(normalizedError, 'VERSION_CONFLICT')) {
        await loadVehicle('refreshing');
        setSubmitError(getSubmitError(normalizedError));
        reportError(normalizedError);
        return null;
      }

      if (isPotentiallyAmbiguousMutationError(normalizedError)) {
        try {
          const freshVehicle = await service.getVehicle(vehicle.id);
          const freshInput = toEditableVehicleInput(createFormFromVehicle(freshVehicle));

          if (areEditableInputsEqual(freshInput, desiredInput)) {
            const freshForm = createFormFromVehicle(freshVehicle);

            setVehicle(freshVehicle);
            setForm(freshForm);
            setInitialInput(toEditableVehicleInput(freshForm));
            setStatus('success');
            return freshVehicle;
          }
        } catch {
          // Keep the original mutation error visible; reconciliation is best effort.
        }
      }

      reportError(normalizedError);
      setSubmitError(getSubmitError(normalizedError));
      return null;
    } finally {
      isSavingRef.current = false;
      setIsSaving(false);
    }
  }, [canSubmit, currentInput, loadVehicle, reportError, service, vehicle]);

  return useMemo(
    () => ({
      canSubmit,
      clearSubmitError: () => setSubmitError(null),
      fieldErrors,
      form,
      hasChanges,
      isSaving,
      refresh,
      serviceClassOptions: adminVehicleServiceClassOptions,
      setName: (name: string) => {
        setSubmitError(null);
        setForm((current) => ({ ...current, name }));
      },
      setRegistrationNumber: (registrationNumber: string) => {
        setSubmitError(null);
        setForm((current) => ({
          ...current,
          registrationNumber: formatVehicleRegistrationNumberInput(
            registrationNumber,
          ),
        }));
      },
      setServiceClass: (serviceClass: VehicleServiceClass) => {
        setSubmitError(null);
        setForm((current) => ({ ...current, serviceClass }));
      },
      status,
      submit,
      submitError,
      vehicle,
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
      vehicle,
    ],
  );
}
