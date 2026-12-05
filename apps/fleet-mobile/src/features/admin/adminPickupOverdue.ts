import type { AdminAttentionEvent } from './adminOverviewModel';

const MINUTE_MS = 60_000;

export const getAdminAttentionDescription = (
  event: AdminAttentionEvent,
  now = Date.now(),
): string => {
  if (!event.pickupOverdue) return event.description;
  const scheduledAt = Date.parse(event.pickupOverdue.scheduledAt ?? '');
  if (!Number.isFinite(scheduledAt) || !Number.isFinite(now)) {
    return 'Час подачі минув';
  }
  const elapsed = now - scheduledAt;
  if (elapsed < 0) return 'Час подачі ще не настав';
  if (elapsed < MINUTE_MS) return 'Час подачі прострочено менше ніж на 1 хв';
  const totalMinutes = Math.floor(elapsed / MINUTE_MS);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  const parts = [days ? `${days} дн` : '', hours ? `${hours} год` : '', minutes ? `${minutes} хв` : ''];
  return `Час подачі прострочено на ${parts.filter(Boolean).join(' ')}`;
};

interface MinuteClockRuntime {
  now(): number;
  schedule(callback: () => void, delay: number): ReturnType<typeof setTimeout>;
  cancel(timer: ReturnType<typeof setTimeout>): void;
}

/** Local presentation only; start on focus/foreground, stop on blur/background. */
export const startAdminOverdueClock = (
  onTick: (now: number) => void,
  scheduledAt: string | null,
  runtime: MinuteClockRuntime = { now: Date.now, schedule: setTimeout, cancel: clearTimeout },
) => {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const origin = Date.parse(scheduledAt ?? '');
  const tick = () => {
    if (stopped) return;
    const now = runtime.now();
    onTick(now);
    // Align to the pickup's minute boundary rather than the screen opening time.
    const elapsed = now - (Number.isFinite(origin) ? origin : 0);
    const delay = MINUTE_MS - ((elapsed % MINUTE_MS + MINUTE_MS) % MINUTE_MS);
    timer = runtime.schedule(tick, delay);
  };
  tick();
  return () => {
    stopped = true;
    if (timer !== undefined) runtime.cancel(timer);
  };
};
