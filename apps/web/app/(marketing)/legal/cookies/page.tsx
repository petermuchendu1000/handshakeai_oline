import type { Metadata } from 'next';
import { defineLegalDocument } from '../../../../content/schema';
import json from '../../../../content/legal/cookies.json';
import { LegalDocumentView } from '../../_components/legal';
import { LegalVersionStrip, loadLegalState } from '../../_content/legal-state';

/**
 * S-17 Cookie policy and preferences, `/legal/cookies`.
 *
 * Data wiring (module 23): the version in force comes from `content.GetLegalDocument` (§5.2). There is no
 * preference form on this host: marketing analytics are cookieless (D-22), so no non-essential cookie is set and
 * there is nothing to accept or reject (23 §4.9). Where a choice IS needed — the app and labs hosts — it is
 * recorded by 26's `platform.RecordAnalyticsConsent`, the one consent store (35 R-127); `content.cookie_consents`
 * is dropped and this module records no cookie choice of its own.
 */
export const pageId = 'S-17';
export const dynamic = 'force-dynamic';

const doc = defineLegalDocument(json);

export const metadata: Metadata = { title: doc.title, description: doc.description };

export default async function Page() {
  const state = await loadLegalState('cookies');
  return (
    <LegalDocumentView
      doc={doc}
      before={<LegalVersionStrip state={state} versionLineKey="S-17.cookies.versionLine" />}
    />
  );
}
