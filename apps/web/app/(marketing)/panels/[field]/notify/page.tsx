import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Banner, Checkbox, Field, Input, Select } from '@pantheons/ui';
import { definePage } from '../../../../../content/schema';
import json from '../../../../../content/pages/m-19-notify.json';
import fieldsJson from '../../../../../content/pages/m-03-fields.json';
import { PostForm } from '../../../_components/forms';
import { Section, firstParam, type SearchParams } from '../../../_components/sections';
import { MarketingSite } from '../../../_components/site';
import { CopyGate, plainText, resolveStrings } from '../../../_components/text';

/**
 * M-19 Panel waitlist / notify me, `/panels/:field/notify`.
 *
 * The form is live: it posts to `/forms/waitlist`, which hands it to staffing's
 * `subscribeToWaitlist` (14 §4.3). That flow needs the opening-alerts consent, runs the
 * automated bot check (fail closed), rate-limits on a keyed hash of the requester's address and
 * stores a `pending_confirmation` subscription. Every string on this page describes that, and
 * the result banner names the outcome the endpoint actually reported.
 */
export const pageId = 'M-19';

const page = definePage(json);
const s = resolveStrings(page.strings);
function str(key: string): string {
  return plainText(s[key] ?? '');
}
const fieldNames: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(fieldsJson.fields).map(([k, v]) => [k, v.name]),
);

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

/**
 * The statuses `/forms/waitlist` sets, and how each one reads. `not-open` is kept because the
 * generic form endpoint still uses it, and on this page it can only mean the submission was
 * refused before anything was stored.
 */
const RESULTS: Readonly<Record<string, { key: string; tone: 'standing' | 'notice' | 'review' | 'restricted' }>> = {
  // `notice`, not `standing`: the entry is held pending the visitor's own confirmation and is deleted if it never
  // comes, so the success tick would say "done" about something that is not done. The clock says what is true, and
  // the tick belongs on /waitlist/confirm, where the thing it marks has actually happened.
  waitlisted: { key: 'ok', tone: 'notice' },
  'needs-consent': { key: 'needsConsent', tone: 'review' },
  'needs-detail': { key: 'needsDetail', tone: 'review' },
  'too-many': { key: 'tooMany', tone: 'review' },
  'check-failed': { key: 'checkFailed', tone: 'restricted' },
  error: { key: 'error', tone: 'restricted' },
  'not-open': { key: 'error', tone: 'restricted' },
};

type Params = Promise<{ field: string }>;

export default async function Page({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const { field } = await params;
  if (!/^[a-z-]{2,40}$/.test(field)) notFound();
  const known = fieldNames[field];
  const name = known ?? str('status.otherName');
  const status = firstParam((await searchParams).status);
  const outcome = status === undefined ? undefined : RESULTS[status];
  return (
    <MarketingSite audience="practitioners" currentHref="/briefs">
      <div className="mk-page mk-narrow" data-page-id={pageId}>
        <header className="mk-hero">
          <div className="mk-hero__text">
            <p className="pa-eyebrow">{page.hero.eyebrow}</p>
            <h1 className="mk-hero__title">{str('form.title')}</h1>
          </div>
        </header>
        <section className="mk-panel" aria-labelledby="status-title">
          <h2 className="mk-panel__title" id="status-title">
            {str('status.title').replace('{field}', name)}
          </h2>
          <p className="mk-p">{str('status.forecast')}</p>
          <p className="mk-p">
            <CopyGate
              value={{ gate: ['C7'], key: 'M-19.status.why', live: str('status.why.live'), prelive: str('status.why.prelive') }}
            />
          </p>
        </section>
        <section className="mk-section" aria-labelledby="notify-form-title">
          <h2 className="pa-visually-hidden" id="notify-form-title">
            {str('form.title')}
          </h2>
          <PostForm
            form="waitlist"
            returnPath={`/panels/${field}/notify`}
            submitLabel={str('form.submit')}
            note={str('form.note')}
            result={
              outcome ? (
                <Banner tone={outcome.tone} title={str(`result.${outcome.key}.title`)} live="polite" className="mk-notopen">
                  <p>{str(`result.${outcome.key}.body`)}</p>
                </Banner>
              ) : undefined
            }
          >
            <Field label={str('form.email')} required>
              <Input name="email" type="email" autoComplete="email" required />
            </Field>
            {known ? (
              <Field label={str('form.field')}>
                <Input name="field" defaultValue={known} readOnly />
              </Field>
            ) : (
              <Field label={str('form.fieldOther')} hint={str('form.fieldOtherHint')} required>
                <Input name="field" required />
              </Field>
            )}
            <Field label={str('form.country')} hint={str('form.countryHint')} required>
              <Input name="country" autoComplete="country-name" required />
            </Field>
            <Field label={str('form.hours')}>
              <Select
                name="hours"
                options={[
                  { value: '', label: str('form.hoursUnset') },
                  { value: 'low', label: str('form.hoursLow') },
                  { value: 'mid', label: str('form.hoursMid') },
                  { value: 'high', label: str('form.hoursHigh') },
                ]}
              />
            </Field>
            <Checkbox name="consent_briefs" value="yes" label={str('form.consentBriefs')} />
            <Checkbox name="consent_updates" value="yes" label={str('form.consentUpdates')} />
          </PostForm>
        </section>
        {page.sections.map((section) => (
          <Section key={section.id} section={section} />
        ))}
      </div>
    </MarketingSite>
  );
}
