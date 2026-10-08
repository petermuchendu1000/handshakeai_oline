import type { Metadata } from 'next';
import { Checkbox, Field, Input } from '@pantheons/ui';
import { definePage } from '../../../../content/schema';
import json from '../../../../content/pages/m-31-independence.json';
import { PostForm } from '../../_components/forms';
import { StandardPage, firstParam, type SearchParams } from '../../_components/sections';
import { MarketingSite } from '../../_components/site';

/** M-31 Independence and ownership, `/labs/independence`. No ownership facts are stated until documented. */
export const pageId = 'M-31';

const page = definePage(json);
const s = page.strings;
function str(key: string): string {
  return s[key] ?? '';
}

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const notOpen = firstParam((await searchParams).status) === 'not-open';
  const form = (
    <PostForm form="diligence" returnPath="/labs/independence" submitLabel={str('form.submit')} notOpen={notOpen}>
      <Field label={str('form.email')} required>
        <Input name="email" type="email" autoComplete="email" required />
      </Field>
      <Field label={str('form.company')} required>
        <Input name="company" autoComplete="organization" required />
      </Field>
      <Field label={str('form.role')}>
        <Input name="role" autoComplete="organization-title" />
      </Field>
      <Checkbox name="nda" value="yes" label={str('form.nda')} required />
    </PostForm>
  );
  return (
    <MarketingSite audience="labs" mood="lab" currentHref="/labs/independence">
      <StandardPage page={page} slots={{ diligence: form }} />
    </MarketingSite>
  );
}
