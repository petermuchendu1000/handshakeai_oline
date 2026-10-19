import type { Metadata } from 'next';
import { plainText, resolveStrings } from '../_components/text';
import { Button, Card, Field, Select, StatusChip } from '@pantheons/ui';
import type { ActorContext } from '@pantheons/kernel';
import { CheckEligibility, ListJurisdictionEligibility } from '@pantheons/contracts/vetting';
import { runQuery } from '@/server/composition';
import { definePage } from '../../../content/schema';
import json from '../../../content/pages/m-13-eligibility.json';
import { StandardPage, firstParam, type SearchParams } from '../_components/sections';
import { MarketingSite } from '../_components/site';
import { previewEligibility, previewJurisdictions } from '../_lib/eligibility-preview';
import { t } from '../../(app)/app-shell/_vetting/messages';

/**
 * M-13 Eligibility ("Can I work from…?"), `/eligibility`. Answered from data (vetting.ListJurisdictionEligibility
 * and CheckEligibility), never a hard-coded country list: the checker is a GET form (works with JavaScript off)
 * that resolves one country, and the published rows are grouped by status. Only this page's data loading and form
 * handler are wired here; the page's chrome and copy stay in the content catalogue.
 */
export const pageId = 'M-13';
export const dynamic = 'force-dynamic';

const page = definePage(json);
const s = resolveStrings(page.strings);
const str = (key: string): string => plainText(s[key] ?? '');

const anon = (): ActorContext => ({ kind: 'anonymous', userId: null, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' });

/**
 * Run a query, or answer null when it cannot run at all.
 *
 * `runQuery` throws while it is being called, not from the promise it returns: with no `DATABASE_URL` the
 * throw happens inside `getDb()` before there is a promise to attach anything to. So `.catch()` on the call
 * never runs, and the page 500s exactly as if nothing had been written. The call has to sit inside a `try`.
 */
async function attempt<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch {
    return null;
  }
}

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

const ANSWER_KEY = { eligible: 'S-11.eligible.title', not_yet: 'S-11.notYet.title', not_possible: 'S-11.notPossible.title' } as const;
const ANSWER_TONE = { eligible: 'standing', not_yet: 'review', not_possible: 'restricted' } as const;

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const actor = anon();
  const raw = firstParam((await searchParams).country);
  const country = raw && /^[A-Za-z]{2}$/.test(raw) ? raw.toUpperCase() : null;

  // `runQuery` throws rather than answering when there is no database to reach, so this page could never show
  // its own empty state: it 500ed. In a preview build the seeded jurisdiction list answers instead.
  const [list, answer] = await Promise.all([
    attempt(() => runQuery(ListJurisdictionEligibility, actor, {})),
    country
      ? attempt(() => runQuery(CheckEligibility, actor, { countryCode: country, regionCode: null, source: 'm13' }))
      : Promise.resolve(null),
  ]);
  const data = list?.ok
    ? list.value
    : (previewJurisdictions() ?? { eligible: [], notYet: [], notPossible: [], countries: [] });
  const a = answer?.ok ? answer.value : country ? previewEligibility(country) : null;
  const countryName = (code: string) => data.countries.find((c) => c.code === code)?.name ?? code;

  const groups: { title: string; rows: typeof data.eligible }[] = [
    { title: t('M-13.groups.eligible'), rows: data.eligible },
    { title: t('M-13.groups.notYet'), rows: data.notYet },
    { title: t('M-13.groups.notPossible'), rows: data.notPossible },
  ];

  const checker = (
    <div className="mk-eligibility">
      <form method="get" action="/eligibility" className="mk-form">
        <Field label={str('form.country')} hint={str('form.countryHint')} required>
          <Select
            name="country"
            required
            defaultValue={country ?? ''}
            placeholder={str('form.country')}
            options={data.countries.map((c) => ({ value: c.code, label: c.name }))}
          />
        </Field>
        <div className="mk-form__actions">
          <Button type="submit">{str('form.submit')}</Button>
        </div>
      </form>

      {a ? (
        <Card title={t('M-13.answer.heading')} headingLevel={3}>
          <p>
            <StatusChip tone={ANSWER_TONE[a.eligibility]}>{t(ANSWER_KEY[a.eligibility], { country: countryName(a.countryCode) })}</StatusChip>
          </p>
          {a.eligibility === 'not_yet' && a.expectedOn ? <p className="mk-form__note">{t('S-11.notYet.expected', { date: a.expectedOn })}</p> : null}
        </Card>
      ) : null}

      {groups.every((g) => g.rows.length === 0) ? (
        <p className="mk-form__note">{t('M-13.empty')}</p>
      ) : (
        groups
          .filter((g) => g.rows.length > 0)
          .map((g) => (
            <section key={g.title} className="mk-eligibility__group">
              <h3>{g.title}</h3>
              <ul>
                {g.rows.map((r) => (
                  <li key={`${r.countryCode}-${r.regionCode ?? ''}`}>{r.countryName ?? countryName(r.countryCode)}</li>
                ))}
              </ul>
            </section>
          ))
      )}
    </div>
  );

  return (
    <MarketingSite audience="practitioners" currentHref="/eligibility">
      <StandardPage page={page} slots={{ checker }} />
    </MarketingSite>
  );
}
