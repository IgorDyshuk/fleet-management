import { useId, useLayoutEffect, useRef } from 'react';
import {
  formatUkrainianPhone, parseUkrainianPhoneInput,
} from '../../../../fleet-mobile/src/components/ukrainianPhone';

/** Browser adapter of mobile UkrainianPhoneInput, using its parser and mask. */
export function UkrainianPhoneInput({ value, error, onChange }: {
  value: string; error?: string; onChange: (value: string) => void;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingCaret = useRef<number | null>(null);
  const display = formatUkrainianPhone(value);
  useLayoutEffect(() => {
    if (pendingCaret.current === null || document.activeElement !== inputRef.current) return;
    inputRef.current?.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = null;
  });

  const accept = (next: string, caret: number) => {
    const parsed = parseUkrainianPhoneInput(next);
    // Match mobile: reject overflow, retain other invalid input for validation.
    if (parsed.error === 'overflow') return;
    if (parsed.error) {
      pendingCaret.current = caret;
      onChange(next);
      return;
    }
    const nationalInput = next.trim().startsWith('0');
    const digitsBeforeCaret = next.slice(0, caret).replace(/\D/g, '').length + (nationalInput ? 2 : 0);
    let position = 0;
    let digits = 0;
    while (position < parsed.displayValue.length && digits < digitsBeforeCaret) {
      if (/\d/.test(parsed.displayValue[position])) digits += 1;
      position += 1;
    }
    pendingCaret.current = Math.max(3, position);
    onChange(parsed.canonicalValue);
  };

  return <div className="form-field phone-field">
    <label htmlFor={id}>Телефон<span className="required-mark"> *</span></label>
    <input ref={inputRef} id={id} type="tel" inputMode="tel" autoComplete="tel" autoCapitalize="none" autoCorrect="off" spellCheck={false} required
      value={display} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined}
      onChange={(event) => accept(event.target.value, event.target.selectionStart ?? event.target.value.length)}
      onKeyDown={(event) => {
        if (event.key !== 'Backspace' && event.key !== 'Delete') return;
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const input = event.currentTarget;
        if (input.selectionStart !== input.selectionEnd || parseUkrainianPhoneInput(value).error) return;
        const backward = event.key === 'Backspace';
        const caret = input.selectionStart ?? display.length;
        let index = backward ? caret - 1 : caret;
        while (index >= 3 && index < display.length && !/\d/.test(display[index])) index += backward ? -1 : 1;
        event.preventDefault();
        if (index < 3 || index >= display.length) return;
        accept(display.slice(0, index) + display.slice(index + 1), backward ? index : caret);
      }} />
    {error && <p id={`${id}-error`} className="field-error" role="alert">{error}</p>}
  </div>;
}
