export interface LogistAssignmentDraft {
  durationMinutes: number;
  executorPaymentMinor: number;
  paymentText: string;
  selectedVehicleId: string | null;
}

export const LOGIST_DURATION_OPTIONS = [30, 60, 90, 120, 180] as const;

const drafts = new Map<string, LogistAssignmentDraft>();

export const createDefaultLogistAssignmentDraft = (): LogistAssignmentDraft => ({
  durationMinutes: 90,
  executorPaymentMinor: 160_000,
  paymentText: '1600',
  selectedVehicleId: null,
});

export const getLogistAssignmentDraft = (orderId: string) => {
  const draft = drafts.get(orderId);
  return draft ? { ...draft } : null;
};

export const saveLogistAssignmentDraft = (
  orderId: string,
  draft: LogistAssignmentDraft,
) => {
  drafts.set(orderId, { ...draft });
};

export const clearLogistAssignmentDraft = (orderId: string) => {
  drafts.delete(orderId);
};

export const parseMoneyToMinor = (value: string) => {
  const normalized = value.replace(/\s/g, '').replace(',', '.');
  if (!/^\d+(?:\.\d{0,2})?$/.test(normalized)) {
    return null;
  }

  const amount = Number(normalized);
  return Number.isFinite(amount) && amount > 0
    ? Math.round(amount * 100)
    : null;
};

export const getEstimatedEndAt = (
  scheduledAt: string,
  durationMinutes: number,
) => new Date(new Date(scheduledAt).getTime() + durationMinutes * 60_000).toISOString();

export const getCompanyRemainderMinor = (
  clientPriceMinor: number,
  executorPaymentMinor: number,
) => clientPriceMinor - executorPaymentMinor;
