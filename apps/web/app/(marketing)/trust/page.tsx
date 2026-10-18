import type { Metadata } from 'next';
import { plainText, resolveStrings } from '../_components/text';
import { Field, Heading, Input, Select, Textarea } from '@pantheons/ui';
import type { ActorContext } from '@pantheons/kernel';
import { definePage } from '../../../content/schema';
import json from '../../../content/pages/m-32-trust.json';
import { DiligenceList, loadDiligence } from '../_content/diligence';
import { t as ct } from '../_content/messages';
import { PostForm } from '../_components/forms';
import { StandardPage, firstParam, type SearchParams } from '../_components/sections';
import { MarketingSite } from '../_components/site';

/**
 * M-32 Security and trust centre, `/trust`. Status in words: the page states what the register says, never more
 * (`30` §1.2, D-14).
 *
 * Data wiring (module 23): the policy library and the attestation rows come from
 * `content.ListDiligenceDocuments`, which carries each document's true status line and how to get it. The
 * `UploadDiligenceDocument` guard refuses a status line that claims more than 25's Commitment Register reports
 * (CNT-9), so nothing on this page can claim a certification we do not hold.
 */
export const pageId = 'M-32';
export const dynamic = 'force-dynamic';

const page = definePage(json);
const s = resolveStrings(page.strings);
function str(key: string): string {
  return plainText(s[key] ?? '');
}

const anon = (): ActorContext => ({ kind: 'anonymous', userId: null, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' });

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const notOpen = firstParam((await searchParams).status) === 'not-open';
  const [attestations, policies] = await Promise.all([
    loadDiligence(anon(), ['security_attestation', 'insurance', 'ai_act_support']),
    loadDiligence(anon(), ['policy', 'segregation', 'subprocessors', 'authenticity_policy', 'ip_provenance', 'questionnaire_prefill']),
  ]);

  const status = (
    <>
      <Heading level={3}>{ct('M-32.status.attestationsTitle')}</Heading>
      <DiligenceList library={attestations} />
    </>
  );

  const form = (
    <>
      <Heading level={3}>{ct('M-32.documents.libraryTitle')}</Heading>
      <DiligenceList library={policies} />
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
    </>
  );
  return (
    <MarketingSite audience="labs" mood="lab" currentHref="/trust">
      <StandardPage page={page} slots={{ status, documents: form }} />
    </MarketingSite>
  );
}
