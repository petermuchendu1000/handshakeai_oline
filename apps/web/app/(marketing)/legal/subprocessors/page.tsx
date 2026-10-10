import type { Metadata } from 'next';
import { Heading } from '@pantheons/ui';
import { defineLegalDocument } from '../../../../content/schema';
import json from '../../../../content/legal/subprocessors.json';
import { LegalDocumentView } from '../../_components/legal';
import { firstParam, type SearchParams } from '../../_components/sections';
import { LegalVersionStrip, loadLegalState } from '../../_content/legal-state';
import { SubscribeForm, type SubscribeState } from '../../_content/subscribe';
import { t as ct } from '../../_content/messages';

/**
 * S-18 Subprocessors, `/legal/subprocessors`.
 *
 * Data wiring (module 23): the version in force and any scheduled change come from `content.GetLegalDocument`
 * (§5.2), so the page never states an effective date the registry does not hold; "Get told when the subprocessor
 * list changes" is `content.Subscribe(subprocessors)` with double opt-in, and 22 sends
 * `content.subprocessors_update` to those subscribers when a new version is published (22 §2.2).
 */
export const pageId = 'S-18';
export const dynamic = 'force-dynamic';

const doc = defineLegalDocument(json);

export const metadata: Metadata = { title: doc.title, description: doc.description };

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const subscribeState = firstParam((await searchParams).subscribe) as SubscribeState;
  const state = await loadLegalState('subprocessors');
  return (
    <LegalDocumentView
      doc={doc}
      audience="labs"
      before={<LegalVersionStrip state={state} versionLineKey="S-18.subprocessors.versionLine" pendingKey="S-18.subprocessors.pending" />}
      after={
        <>
          <Heading level={2}>{ct('S-18.subprocessors.listTitle')}</Heading>
          <SubscribeForm topic="subprocessors" returnPath="/legal/subprocessors" state={subscribeState} />
        </>
      }
    />
  );
}
