'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../icons/Icon';
import { cx } from '../internal/cx';
import { msg } from '../messages';

export type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** Exit pair: primary action + cancel. */
  footer?: ReactNode;
  /** `sheet` slides from the right on desktop (query panel, audit drawer). */
  variant?: 'modal' | 'sheet';
  closeLabel?: string;
  className?: string;
};

/**
 * Modal dialog on the native <dialog> element: showModal() gives focus containment,
 * Esc to close and an inert background; focus returns to the opener on close.
 * Without JS a dialog cannot open, so every dialog's task must also have a page route.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  variant = 'modal',
  closeLabel,
  className,
}: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const base = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      opener.current = document.activeElement;
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const handleClose = () => {
      if (opener.current instanceof HTMLElement) opener.current.focus();
    };
    const handleCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    el.addEventListener('close', handleClose);
    el.addEventListener('cancel', handleCancel);
    return () => {
      el.removeEventListener('close', handleClose);
      el.removeEventListener('cancel', handleCancel);
    };
  }, [onClose]);

  return (
    <dialog
      ref={ref}
      className={cx('pa-dialog', `pa-dialog--${variant}`, className)}
      aria-labelledby={`${base}-title`}
      aria-describedby={description ? `${base}-desc` : undefined}
    >
      <div className="pa-dialog__header">
        <h2 className="pa-dialog__title" id={`${base}-title`}>
          {title}
        </h2>
        <button type="button" className="pa-dialog__close" onClick={onClose}>
          <Icon name="x" size={20} />
          <span className="pa-visually-hidden">{closeLabel ?? msg('component.dialog.close')}</span>
        </button>
      </div>
      {description ? (
        <p className="pa-dialog__description" id={`${base}-desc`}>
          {description}
        </p>
      ) : null}
      {children ? <div className="pa-dialog__body">{children}</div> : null}
      {footer ? <div className="pa-dialog__footer">{footer}</div> : null}
    </dialog>
  );
}

/** Uncontrolled convenience wrapper: a trigger button that opens a Dialog. */
export function DialogTrigger({
  triggerLabel,
  triggerVariant = 'secondary',
  ...dialog
}: Omit<DialogProps, 'open' | 'onClose' | 'footer'> & {
  triggerLabel: ReactNode;
  triggerVariant?: 'primary' | 'secondary' | 'tertiary';
  footer?: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const { footer, ...rest } = dialog;
  return (
    <>
      <button
        type="button"
        className={cx('pa-button', `pa-button--${triggerVariant}`, 'pa-button--md')}
        onClick={() => setOpen(true)}
      >
        <span className="pa-button__label">{triggerLabel}</span>
      </button>
      <Dialog {...rest} open={open} onClose={close} footer={footer ? footer(close) : undefined} />
    </>
  );
}
