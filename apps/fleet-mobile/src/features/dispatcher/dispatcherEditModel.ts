const onlyDigits = (value: string, limit: number) =>
  value.replace(/\D/g, '').slice(0, limit);

export const formatDispatcherDateInput = (value: string) => {
  const rawDigits = value.replace(/\D/g, '');
  const digits = (rawDigits.length > 6 && rawDigits.slice(4, 6) === '20'
    ? `${rawDigits.slice(0, 4)}${rawDigits.slice(6)}`
    : rawDigits).slice(0, 6);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  return `${digits.slice(0, 2)}.${digits.slice(2, 4)}.${digits.slice(4)}`;
};

export const formatDispatcherTimeInput = (value: string) => {
  const digits = onlyDigits(value, 4);
  return digits.length <= 2 ? digits : `${digits.slice(0, 2)}:${digits.slice(2)}`;
};
