import type { Metadata } from 'next';
import { Field, Input, Textarea } from '@pantheons/ui';
import { defineLegalDocument } from '../../../../content/schema';
import json from '../../../../content/legal/responsible-disclosure.json';
import { PostForm } from '../../_components/forms';
import { LegalDocumentView } from '../../_components/legal';
import { firstParam, type SearchParams } from '../../_components/sections';
import { mt } from '../../_lib/messages';

/** S-21 Responsible disclosure, `/security/disclosure` (+ `/.well-known/security.txt`). */
export const pageId = 'S-21';

const doc = defineLegalDocument(json);

export const metadata: Metadata = { title: doc.title, description: doc.description };

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const notOpen = firstParam((await searchParams).status) === 'not-open';
  return (
    <LegalDocumentView
      doc={doc}
      audience="labs"
      after={
        <section aria-labelledby="report-form-title" className="mk-clause">
          <h2 className="mk-clause__title" id="report-form-title">
            {mt('component.disclosureForm.title')}
          </h2>
          <PostForm form="vulnerability-report" returnPath="/security/disclosure" submitLabel={mt('component.disclosureForm.submit')} notOpen={notOpen}>
            <Field label={mt('component.disclosureForm.summary')} required>
              <Input name="summary" required />
            </Field>
            <Field label={mt('component.disclosureForm.asset')} required>
              <Input name="asset" required />
            </Field>
            <Field label={mt('component.disclosureForm.steps')}>
              <Textarea name="steps" />
            </Field>
            <Field label={mt('component.disclosureForm.impact')}>
              <Textarea name="impact" />
            </Field>
            <Field label={mt('component.disclosureForm.email')}>
              <Input name="email" type="email" autoComplete="email" />
            </Field>
          </PostForm>
        </section>
      }
    />
  );
}
