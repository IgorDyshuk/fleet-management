import { useEffect, useId, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './WorkspaceUI';
import { colors } from './domain';

const variables = Object.fromEntries(Object.entries(colors).map(([key, value]) => [`--fleet-${key}`, value])) as CSSProperties;
let openDialogs = 0;
let savedBodyOverflow = '';

/** Native modal dialog supplies background inertness, focus trapping and Escape. */
export function Modal({ title, subtitle, children, onRequestClose, compact = false, busy = false, closing = false, onClosed, className = '' }: {
  title: string; subtitle?: string; children: ReactNode; onRequestClose: () => void;
  className?: string; compact?: boolean; busy?: boolean; closing?: boolean; onClosed?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (openDialogs === 0) savedBodyOverflow = document.body.style.overflow;
    openDialogs += 1;
    document.body.style.overflow = 'hidden';
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-modal-heading]')?.focus();
    return () => {
      dialog.close();
      openDialogs -= 1;
      if (openDialogs === 0) document.body.style.overflow = savedBodyOverflow;
      if (opener?.isConnected && (!opener.closest('dialog') || opener.closest('dialog')?.open)) opener.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    if (!closing || !onClosed) return;
    // Keep the native dialog in the top layer until its exit has finished.
    const delay = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180;
    const timer = window.setTimeout(onClosed, delay);
    return () => window.clearTimeout(timer);
  }, [closing, onClosed]);
  return createPortal(<dialog ref={ref} style={variables} className={`fleet-modal ${compact ? 'compact-modal' : ''} ${className}`} aria-labelledby={titleId} aria-busy={busy} data-closing={closing} inert={closing}
    onCancel={(event) => { event.preventDefault(); if (!busy && !closing) onRequestClose(); }}
    onClick={(event) => {
      if (event.target !== event.currentTarget || busy || closing) return;
      const box = event.currentTarget.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onRequestClose();
    }}>
    <header className="modal-header"><div><h2 id={titleId} tabIndex={-1} data-modal-heading>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><button type="button" className="icon-button" disabled={busy} onClick={onRequestClose} aria-label="Закрити вікно"><Icon name="close" /></button></header>
    {children}
  </dialog>, document.body);
}
