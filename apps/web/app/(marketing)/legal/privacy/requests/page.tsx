import type { Metadata } from 'next';
import { Field, Input, Radio, Textarea } from '@pantheons/ui';
import { defineLegalDocument } from '../../../../../content/schema';
import json from '../../../../../content/legal/privacy-requests.json';
import { PostForm } from '../../../_components/forms';
import { LegalDocumentView } from '../../../_components/legal';
import { PrivacySwitch } from '../../../_components/privacy-switch';
import { firstParam, type SearchParams } from '../../../_components/sections';
import { t } from '@/i18n/messages';

/** S-14 rights request form, `/legal/privacy/requests`. Posts to the not-open endpoint until 24 exists. */
export const pageId = 'S-14';

const doc = defineLegalDocument(json);

export const metadata: Metadata = { title: doc.title, description: doc.description };

const TYPES = ['access', 'correct', 'delete', 'restrict', 'object', 'portability'] as const;

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const notOpen = firstParam((await searchParams).status) === 'not-open';
  return (
    <LegalDocumentView
      doc={doc}
      before={<PrivacySwitch current="visitors" />}
      after={
        <section aria-labelledby="request-form-title" className="mk-clause">
          <h2 className="mk-clause__title" id="request-form-title">
            {t('component.privacyForm.title')}
          </h2>
          <PostForm form="privacy-request" returnPath="/legal/privacy/requests" submitLabel={t('component.privacyForm.submit')} notOpen={notOpen}>
            <fieldset>
              <legend className="mk-form__step">{t('component.privacyForm.type')}</legend>
              {TYPES.map((type) => (
                <Radio key={type} name="type" value={type} label={t(`component.privacyForm.type.${type}`)} />
              ))}
            </fieldset>
            <Field label={t('component.privacyForm.email')} required>
              <Input name="email" type="email" autoComplete="email" required />
            </Field>
            <Field label={t('component.privacyForm.details')}>
              <Textarea name="details" />
            </Field>
          </PostForm>
        </section>
      }
    />
  );
}
