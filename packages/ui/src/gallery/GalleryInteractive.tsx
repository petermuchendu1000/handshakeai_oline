'use client';

import { Dialog } from '../components/Dialog';
import { ToastButton, ToastProvider } from '../components/Toast';
import { Field, Input } from '../components/Field';
import { useState } from 'react';

/** Client island for the gallery: dialog and toast samples (functions cannot cross the server boundary). */
export function GalleryInteractive() {
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  return (
    <ToastProvider>
      <div className="g-row">
        <button
          type="button"
          className="pa-button pa-button--secondary pa-button--md"
          onClick={() => setOpen(true)}
          data-testid="open-dialog"
        >
          <span className="pa-button__label">Open example dialog</span>
        </button>
        <button
          type="button"
          className="pa-button pa-button--secondary pa-button--md"
          onClick={() => setSheet(true)}
        >
          <span className="pa-button__label">Open example sheet</span>
        </button>
        <ToastButton
          label="Show example toast"
          toast={{ message: 'Example: your draft is saved.', tone: 'standing' }}
        />
      </div>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Example dialog"
        description="Sample content. Esc closes it and focus returns to the button that opened it."
        footer={
          <>
            <button
              type="button"
              className="pa-button pa-button--tertiary pa-button--md"
              onClick={() => setOpen(false)}
            >
              <span className="pa-button__label">Cancel</span>
            </button>
            <button
              type="button"
              className="pa-button pa-button--primary pa-button--md"
              onClick={() => setOpen(false)}
            >
              <span className="pa-button__label">Confirm example</span>
            </button>
          </>
        }
      >
        <Field label="Example field" hint="Sample hint text.">
          <Input name="example" />
        </Field>
      </Dialog>
      <Dialog
        open={sheet}
        onClose={() => setSheet(false)}
        title="Example sheet"
        variant="sheet"
        description="Sample side sheet, as used for the pay query panel."
      >
        <p>Sample sheet content.</p>
      </Dialog>
    </ToastProvider>
  );
}
