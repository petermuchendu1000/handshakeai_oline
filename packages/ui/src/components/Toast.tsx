'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Icon, type IconName } from '../icons/Icon';
import { cx } from '../internal/cx';
import { msg } from '../messages';

export type ToastTone = 'standing' | 'notice' | 'review' | 'restricted' | 'info';
export type ToastInput = {
  message: ReactNode;
  tone?: ToastTone;
  /** Milliseconds before auto-dismiss; 0 keeps it until dismissed. Default 6000. */
  duration?: number;
};
type ToastEntry = Required<Omit<ToastInput, 'message'>> & { id: number; message: ReactNode };

const ToastContext = createContext<((t: ToastInput) => void) | null>(null);

const icons: Record<ToastTone, IconName> = {
  standing: 'check',
  notice: 'clock',
  review: 'info',
  restricted: 'alert',
  info: 'info',
};

/**
 * Calm, polite confirmations ("Saved", "Copied"). Never the only carrier of an error:
 * errors render inline with cause, fix and two exits (E §0.4). The live region is always
 * mounted so announcements are reliable.
 */
export function ToastProvider({
  children,
  regionLabel,
}: {
  children: ReactNode;
  regionLabel?: string;
}) {
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    setToasts((all) => all.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  const show = useCallback(
    (input: ToastInput) => {
      const id = nextId.current++;
      const entry: ToastEntry = {
        id,
        message: input.message,
        tone: input.tone ?? 'info',
        duration: input.duration ?? 6000,
      };
      setToasts((all) => [...all, entry]);
      if (entry.duration > 0)
        timers.current.set(
          id,
          setTimeout(() => dismiss(id), entry.duration),
        );
    },
    [dismiss],
  );

  useEffect(() => {
    const map = timers.current;
    return () => map.forEach((t) => clearTimeout(t));
  }, []);

  const value = useMemo(() => show, [show]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <section
        className="pa-toast-region"
        aria-label={regionLabel ?? msg('component.toast.region')}
      >
        <div role="status" aria-live="polite">
          <ol className="pa-toast-list">
            {toasts.map((t) => (
              <li key={t.id} className={cx('pa-toast', `pa-toast--${t.tone}`)}>
                <Icon name={icons[t.tone]} size={20} />
                <div className="pa-toast__message">{t.message}</div>
                <button type="button" className="pa-toast__dismiss" onClick={() => dismiss(t.id)}>
                  <Icon name="x" size={16} />
                  <span className="pa-visually-hidden">{msg('component.toast.dismiss')}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </ToastContext.Provider>
  );
}

export function useToast(): (t: ToastInput) => void {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}

/** A button that shows a toast when pressed (gallery and simple confirmations). */
export function ToastButton({ label, toast }: { label: ReactNode; toast: ToastInput }) {
  const show = useToast();
  return (
    <button
      type="button"
      className="pa-button pa-button--secondary pa-button--md"
      onClick={() => show(toast)}
    >
      <span className="pa-button__label">{label}</span>
    </button>
  );
}
