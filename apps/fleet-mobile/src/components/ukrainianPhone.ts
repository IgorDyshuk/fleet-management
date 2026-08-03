export type UkrainianPhoneInputError = 'invalid' | 'overflow';

export interface UkrainianPhoneParseResult {
  /** Canonical value used by a controlled phone input, including partial values. */
  canonicalValue: string;
  displayValue: string;
  error: UkrainianPhoneInputError | null;
  isComplete: boolean;
  isValid: boolean;
  nationalDigits: string;
}

const allowedPhoneCharacters = /^[+\d\s().-]*$/;

// The shared input is intentionally limited to Ukrainian mobile numbers. The
// backend applies the same numbering-plan validation, so accepting an arbitrary
// ten-digit value here would let a dispatcher fill the entire form only to get
// a generic server validation error after submitting it.
const ukrainianMobileNetworkCodes = new Set([
  '039',
  '050',
  '063',
  '066',
  '067',
  '068',
  '073',
  '091',
  '092',
  '093',
  '094',
  '095',
  '096',
  '097',
  '098',
  '099',
]);

const emptyResult = (): UkrainianPhoneParseResult => ({
  canonicalValue: '',
  displayValue: '+38',
  error: null,
  isComplete: false,
  isValid: false,
  nationalDigits: '',
});

const formatNationalDigits = (nationalDigits: string) => {
  if (!nationalDigits) {
    return '+38';
  }

  if (nationalDigits.length <= 3) {
    return `+38 (${nationalDigits}`;
  }

  const operator = nationalDigits.slice(0, 3);
  const subscriber = nationalDigits.slice(3);
  const groups = [subscriber.slice(0, 3), subscriber.slice(3, 5), subscriber.slice(5, 7)].filter(Boolean);

  return `+38 (${operator})${groups.length ? ` ${groups.join(' ')}` : ''}`;
};

const invalidResult = (
  value: string,
  error: UkrainianPhoneInputError = 'invalid',
): UkrainianPhoneParseResult => ({
  canonicalValue: value.trim(),
  displayValue: value.trim() || '+38',
  error,
  isComplete: false,
  isValid: false,
  nationalDigits: '',
});

/**
 * Parses Ukrainian mobile numbers without accepting arbitrary international
 * numbers. Partial values are valid input states but are not submit-valid.
 */
export const parseUkrainianPhoneInput = (
  value: string | null | undefined,
): UkrainianPhoneParseResult => {
  const source = value?.trim() ?? '';

  if (!source) {
    return emptyResult();
  }

  if (!allowedPhoneCharacters.test(source) || /\+/.test(source.slice(1))) {
    return invalidResult(source);
  }

  const digits = source.replace(/\D/g, '');
  const startsWithPlus = source.startsWith('+');
  let nationalDigits = '';

  if (startsWithPlus) {
    if (digits === '' || digits === '3' || digits === '38') {
      return {
        ...emptyResult(),
        canonicalValue: '+38',
        displayValue: '+38',
      };
    }

    if (!digits.startsWith('380')) {
      return invalidResult(source);
    }

    nationalDigits = `0${digits.slice(3)}`;
  } else if (digits.startsWith('380')) {
    nationalDigits = `0${digits.slice(3)}`;
  } else if (digits.startsWith('0')) {
    nationalDigits = digits;
  } else if (digits === '3' || digits === '38') {
    return {
      ...emptyResult(),
      canonicalValue: '+38',
      displayValue: '+38',
    };
  } else {
    return invalidResult(source);
  }

  if (nationalDigits.length > 10) {
    return invalidResult(source, 'overflow');
  }

  const isComplete = nationalDigits.length === 10;
  return {
    canonicalValue: nationalDigits ? `+38${nationalDigits}` : '+38',
    displayValue: formatNationalDigits(nationalDigits),
    error: null,
    isComplete,
    isValid: isComplete && ukrainianMobileNetworkCodes.has(nationalDigits.slice(0, 3)),
    nationalDigits,
  };
};

export const formatUkrainianPhone = (value: string | null | undefined) =>
  parseUkrainianPhoneInput(value).displayValue;

/** Returns E.164 only for a complete Ukrainian number. */
export const normalizeUkrainianPhone = (
  value: string | null | undefined,
): string | null => {
  const parsed = parseUkrainianPhoneInput(value);

  if (!value?.trim()) {
    return null;
  }

  return parsed.isValid ? `+380${parsed.nationalDigits.slice(1)}` : parsed.canonicalValue;
};

export const isCompleteUkrainianPhone = (
  value: string | null | undefined,
) => parseUkrainianPhoneInput(value).isValid;
