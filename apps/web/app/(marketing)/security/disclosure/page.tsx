import type { Metadata } from 'next';
import { Field, Input, Textarea } from '@pantheons/ui';
import { defineLegalDocument } from '../../../../content/schema';
import json from '../../../../content/legal/responsible-disclosure.json';
import { PostForm } from '../../_components/forms';
import { LegalDocumentView } from '../../_components/legal';
import { firstParam, type SearchParams } from '../../_components/sections';
import { t } from '@/i18n/messages';

/** S-21 Responsible disclosure, `/security/disclosure` (+ `/.well-known/security.txt`). */
export const pageId = 'S-21';

const doc = defineLegalDocument(json);

export const metadata: Metadata = { title: doc.title, description: doc.description };

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const notOpen = firstParam((await searchParams).status) === 'not-open';
  return (
    <LegalDocumentView
      doc={doc}
      // A security researcher is neither a practitioner nor a client, so this page keeps the chrome of
      // whoever is reading it rather than handing everybody the lab footer.
      audience="shared"
      after={
        <section aria-labelledby="report-form-title" className="mk-clause">
          <h2 className="mk-clause__title" id="report-form-title">
            {t('component.disclosureForm.title')}
          </h2>
          <PostForm form="vulnerability-report" returnPath="/security/disclosure" submitLabel={t('component.disclosureForm.submit')} notOpen={notOpen}>
            <Field label={t('component.disclosureForm.summary')} required>
              <Input name="summary" required />
            </Field>
            <Field label={t('component.disclosureForm.asset')} required>
              <Input name="asset" required />
            </Field>
            <Field label={t('component.disclosureForm.steps')}>
              <Textarea name="steps" />
            </Field>
            <Field label={t('component.disclosureForm.impact')}>
              <Textarea name="impact" />
            </Field>
            <Field label={t('component.disclosureForm.email')}>
              <Input name="email" type="email" autoComplete="email" />
            </Field>
          </PostForm>
        </section>
      }
    />
  );
}
