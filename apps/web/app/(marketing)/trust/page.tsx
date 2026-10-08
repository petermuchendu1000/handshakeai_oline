import type { Metadata } from 'next';
import { Field, Input, Select, Textarea } from '@pantheons/ui';
import { definePage } from '../../../content/schema';
import json from '../../../content/pages/m-32-trust.json';
import { PostForm } from '../_components/forms';
import { StandardPage, firstParam, type SearchParams } from '../_components/sections';
import { MarketingSite } from '../_components/site';

/** M-32 Security and trust centre, `/trust`. Status in words: SOC 2 not started (`30` §1.2, D-14). */
export const pageId = 'M-32';

const page = definePage(json);
const s = page.strings;
function str(key: string): string {
  return s[key] ?? '';
}

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const notOpen = firstParam((await searchParams).status) === 'not-open';
  const form = (
    <PostForm form="security-documents" returnPath="/trust" submitLabel={str('form.submit')} notOpen={notOpen}>
      <Field label={str('form.email')} required>
        <Input name="email" type="email" autoComplete="email" required />
      </Field>
      <Field label={str('form.company')} required>
        <Input name="company" autoComplete="organization" required />
      </Field>
      <Field label={str('form.need')}>
        <Select
          name="need"
          options={[
            { value: 'overview', label: str('form.needSecurity') },
            { value: 'questionnaire', label: str('form.needQuestionnaire') },
            { value: 'dpa', label: str('form.needDpa') },
            { value: 'other', label: str('form.needOther') },
          ]}
        />
      </Field>
      <Field label={str('form.details')}>
        <Textarea name="details" />
      </Field>
    </PostForm>
  );
  return (
    <MarketingSite audience="labs" mood="lab" currentHref="/trust">
      <StandardPage page={page} slots={{ documents: form }} />
    </MarketingSite>
  );
}
