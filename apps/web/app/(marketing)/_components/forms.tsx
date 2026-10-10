/**
 * Forms on public pages. For most of them the service behind the form is not running yet (M-04
 * notify, M-05 apply, M-13, M-31/M-32 document requests, M-43, S-14 rights request, S-21
 * report): the form posts to `/forms/<name>`, which keeps nothing and redirects back with
 * `?status=not-open` (`../forms/[form]/route.ts`), and a visible line under the form says so
 * before anyone types.
 *
 * The M-19 waitlist form is the exception: its service is live, so it passes its own `note`
 * (what the live service keeps) and its own `result` banner (what the submission did), and the
 * "does not send anything yet" line must not appear on it.
 *
 * Works without JavaScript: a plain POST and a 303 redirect.
 *
 * Every form carries the automated bot check (<BotCheck>, 30 §3.5 TB1). The widget writes the
 * `cf-turnstile-response` field the server verifies; when no site key is configured there is no
 * widget, the server refuses every submission, and the check's own banner says so before anyone
 * types (14 §8, 23 §8: fail closed, never a silent pass).
 */
import { Banner, Button } from '@pantheons/ui';
import type { ReactNode } from 'react';
import type { FormName } from '../_lib/forms';
import { t } from '@/i18n/messages';
import { BotCheck } from './bot-check';

export function PostForm({
  form,
  returnPath,
  submitLabel,
  children,
  id = 'form',
  labelledBy,
  notOpen = false,
  note,
  result,
}: {
  form: FormName;
  /** Path of the page that renders the form; the not-open notice is shown there. */
  returnPath: string;
  submitLabel: string;
  children: ReactNode;
  id?: string;
  labelledBy?: string;
  /** True after a submission came back from `/forms/<name>`: the notice shows at the form. */
  notOpen?: boolean;
  /**
   * Replaces the "this form does not send anything yet" line. A form whose service is live
   * passes the line that describes what that service keeps, so the page never understates it.
   */
  note?: string;
  /** Result banner for a live form, rendered where the not-open notice would be. */
  result?: ReactNode;
}) {
  return (
    <form
      method="post"
      action={`/forms/${form}`}
      className="mk-form"
      id={id}
      aria-labelledby={labelledBy}
      noValidate={false}
    >
      {result ?? <NotOpenNotice show={notOpen} />}
      <input type="hidden" name="return" value={returnPath} />
      {children}
      <BotCheck action={form} />
      <p className="mk-form__note">{note ?? t('component.notOpen.formNote')}</p>
      <div className="mk-form__actions">
        <Button type="submit">{submitLabel}</Button>
      </div>
    </form>
  );
}

/** Shown after a form posts to a service that does not run yet (no data is kept). */
export function NotOpenNotice({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <Banner tone="review" title={t('component.notOpen.title')} live="polite" className="mk-notopen">
      <p>{t('component.notOpen.body')}</p>
    </Banner>
  );
}
