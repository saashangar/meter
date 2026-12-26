import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './icons';

// One dialog at a time, and one toast.

interface Overlay {
  open(label: string, body: (close: () => void) => ReactNode): void;
  close(): void;
  toast(text: string): void;
}

const OverlayContext = createContext<Overlay | null>(null);
export const useOverlay = () => useContext(OverlayContext)!;

export function OverlayProvider({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<{ label: string; body: (close: () => void) => ReactNode } | null>(null);
  const [toast, setToast] = useState({ text: '', on: false });
  const back = useRef<Element | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const timer = useRef(0);

  const close = useCallback(() => {
    setDialog(null);
    const el = back.current as HTMLElement | null;
    if (el?.isConnected) el.focus({ preventScroll: true });
  }, []);
  const api: Overlay = {
    open: (label, body) => {
      back.current = document.activeElement;
      setDialog({ label, body });
    },
    close,
    toast: (text) => {
      setToast({ text, on: true });
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setToast((t) => ({ ...t, on: false })), 1800);
    },
  };

  // a link followed from inside a dialog leaves the dialog behind
  useEffect(() => {
    const leave = () => setDialog(null);
    addEventListener('hashchange', leave);
    return () => removeEventListener('hashchange', leave);
  }, []);

  useEffect(() => {
    if (!dialog) return;
    const first = box.current?.querySelector<HTMLElement>('[data-autofocus]') ?? box.current?.querySelector('button');
    first?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key === 'Tab' && box.current) {
        const f = [...box.current.querySelectorAll<HTMLElement>('a[href],button,input,select,textarea')];
        const i = f.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length]?.focus();
      }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [dialog, close]);

  return (
    <OverlayContext.Provider value={api}>
      {children}
      <div id="overlay">
        {dialog && (
          <div className="veil" onClick={(e) => e.target === e.currentTarget && close()}>
            <div className="dlg" role="dialog" aria-modal="true" aria-label={dialog.label} ref={box}>
              {dialog.body(close)}
            </div>
          </div>
        )}
      </div>
      <div className={`toast${toast.on ? ' on' : ''}`} role="status" aria-live="polite">{toast.text}</div>
    </OverlayContext.Provider>
  );
}

export function DialogHead({ title, close }: { title: string; close: () => void }) {
  return (
    <div className="hd">
      <h2>{title}</h2>
      <button className="btn icon" onClick={close} aria-label="Close"><Icon name="x" /></button>
    </div>
  );
}

/** Copy a trace id: the clipboard API where allowed, else the old way. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = Object.assign(document.createElement('textarea'), { value: text });
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}
