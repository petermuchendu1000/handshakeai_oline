import type { Metadata } from 'next';
import { Field, Input, Radio, Textarea } from '@pantheons/ui';
import { defineLegalDocument } from '../../../../../content/schema';
import json from '../../../../../content/legal/privacy-requests.json';
import { PostForm } from '../../../_components/forms';
import { LegalDocumentView } from '../../../_components/legal';
import { PrivacySwitch } from '../../../_components/privacy-switch';
import { firstParam, type SearchParams } from '../../../_components/sections';
import { mt } from '../../../_lib/messages';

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
            {mt('component.privacyForm.title')}
          </h2>
          <PostForm form="privacy-request" returnPath="/legal/privacy/requests" submitLabel={mt('component.privacyForm.submit')} notOpen={notOpen}>
            <fieldset>
              <legend className="mk-form__step">{mt('component.privacyForm.type')}</legend>
              {TYPES.map((t) => (
                <Radio key={t} name="type" value={t} label={mt(`component.privacyForm.type.${t}`)} />
              ))}
            </fieldset>
            <Field label={mt('component.privacyForm.email')} required>
              <Input name="email" type="email" autoComplete="email" required />
            </Field>
            <Field label={mt('component.privacyForm.details')}>
              <Textarea name="details" />
            </Field>
          </PostForm>
        </section>
      }
    />
  );
}
