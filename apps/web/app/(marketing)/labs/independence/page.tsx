import type { Metadata } from 'next';
import { plainText, resolveStrings } from '../../_components/text';
import { Checkbox, Field, Heading, Input } from '@pantheons/ui';
import type { ActorContext } from '@pantheons/kernel';
import { definePage } from '../../../../content/schema';
import json from '../../../../content/pages/m-31-independence.json';
import { DiligenceList, OwnershipDisclosure, loadDiligence } from '../../_content/diligence';
import { SubscribeForm, type SubscribeState } from '../../_content/subscribe';
import { t as ct } from '../../_content/messages';
import { PostForm } from '../../_components/forms';
import { StandardPage, firstParam, type SearchParams } from '../../_components/sections';
import { MarketingSite } from '../../_components/site';

/**
 * M-31 Independence and ownership, `/labs/independence`. No ownership facts are stated until documented.
 *
 * Data wiring (module 23): the ownership and governance documents come from `content.ListDiligenceDocuments`, so the
 * page states whatever the library truly holds, a published disclosure with its date, or plainly that it is not
 * published yet (C16, M-24). "Get told when the ownership disclosure changes" is `content.Subscribe(ownership)`
 * with double opt-in; 22 sends `content.ownership_update` to those subscribers and `lab.ownership_change` to every
 * lab admin when a new `ownership` document becomes current (23 §4.8).
 */
export const pageId = 'M-31';
export const dynamic = 'force-dynamic';

const page = definePage(json);
const s = resolveStrings(page.strings);
function str(key: string): string {
  return plainText(s[key] ?? '');
}

const anon = (): ActorContext => ({ kind: 'anonymous', userId: null, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' });

export const metadata: Metadata = { title: page.meta.title, description: page.meta.description };

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const notOpen = firstParam(params.status) === 'not-open';
  const subscribeState = firstParam(params.subscribe) as SubscribeState;
  const library = await loadDiligence(anon(), ['ownership', 'governance', 'exclusivity', 'litigation']);

  const ownership = (
    <>
      <Heading level={3}>{ct('M-31.ownership.disclosureTitle')}</Heading>
      <OwnershipDisclosure library={library} />
      <Heading level={3}>{ct('M-31.ownership.documentsTitle')}</Heading>
      <DiligenceList library={library} />
      <SubscribeForm topic="ownership" returnPath="/labs/independence" state={subscribeState} />
    </>
  );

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
      <StandardPage page={page} slots={{ ownership, diligence: form }} />
    </MarketingSite>
  );
}
