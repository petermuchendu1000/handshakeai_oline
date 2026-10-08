/**
 * Forms on public pages whose services are not running yet (M-04 notify, M-05 apply, M-13,
 * M-19, M-31/M-32 document requests, M-43, S-14 rights request, S-21 report). Each form posts
 * to `/forms/<name>`, which keeps nothing and redirects back with `?status=not-open`
 * (`../forms/[form]/route.ts`). A visible line under every form says so before anyone types.
 * Works without JavaScript: a plain POST and a 303 redirect.
 */
import { Banner, Button } from '@pantheons/ui';
import type { ReactNode } from 'react';
import type { FormName } from '../_lib/forms';
import { mt } from '../_lib/messages';

export function PostForm({
  form,
  returnPath,
  submitLabel,
  children,
  id = 'form',
  labelledBy,
  notOpen = false,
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
      <NotOpenNotice show={notOpen} />
      <input type="hidden" name="return" value={returnPath} />
      {children}
      <p className="mk-form__note">{mt('component.notOpen.formNote')}</p>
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
    <Banner tone="review" title={mt('component.notOpen.title')} live="polite" className="mk-notopen">
      <p>{mt('component.notOpen.body')}</p>
    </Banner>
  );
}
