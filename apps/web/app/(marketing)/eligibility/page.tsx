import type { Metadata } from 'next';
import { Field, Input, Radio } from '@pantheons/ui';
import { definePage } from '../../../content/schema';
import json from '../../../content/pages/m-13-eligibility.json';
import { PostForm } from '../_components/forms';
import { StandardPage, firstParam, type SearchParams } from '../_components/sections';
import { MarketingSite } from '../_components/site';

/**
 * M-13 Eligibility ("Can I work from…?"), `/eligibility`. The country list (eligibility answers)
 * needs live data that does not exist yet, so the checker posts to the not-open endpoint.
 */
export const pageId = 'M-13';

const page = definePage(json);
const s = page.strings;
function str(key: string): string {
  return s[key] ?? '';
}

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const notOpen = firstParam((await searchParams).status) === 'not-open';
  const checker = (
    <PostForm form="eligibility" returnPath="/eligibility" submitLabel={str('form.submit')} notOpen={notOpen}>
      <Field label={str('form.country')} hint={str('form.countryHint')} required>
        <Input name="country" autoComplete="country-name" required />
      </Field>
      <fieldset>
        <legend className="mk-form__step">{str('form.authorisation')}</legend>
        <p className="mk-form__note">{str('form.authorisationHint')}</p>
        <Radio name="authorisation" value="yes" label={str('form.yes')} />
        <Radio name="authorisation" value="no" label={str('form.no')} />
        <Radio name="authorisation" value="unsure" label={str('form.unsure')} />
      </fieldset>
    </PostForm>
  );
  return (
    <MarketingSite audience="practitioners" currentHref="/eligibility">
      <StandardPage page={page} slots={{ checker }} />
    </MarketingSite>
  );
}
