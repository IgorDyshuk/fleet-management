const formatTime = (value: string) =>
  new Intl.DateTimeFormat('uk-UA', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Kyiv',
  }).format(new Date(value));

export const formatExecutionInterval = (
  scheduledAt: string,
  scheduledEndAt?: string | null,
) => {
  const start = formatTime(scheduledAt);
  return scheduledEndAt ? `${start} — ${formatTime(scheduledEndAt)}` : start;
};
