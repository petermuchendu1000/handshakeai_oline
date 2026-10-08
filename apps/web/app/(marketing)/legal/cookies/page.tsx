import type { Metadata } from 'next';
import { defineLegalDocument } from '../../../../content/schema';
import json from '../../../../content/legal/cookies.json';
import { LegalDocumentView } from '../../_components/legal';

/** S-17 Cookie policy and preferences, `/legal/cookies`. Draft, not yet in force. */
export const pageId = 'S-17';

const doc = defineLegalDocument(json);

export const metadata: Metadata = { title: doc.title, description: doc.description };

export default function Page() {
  return <LegalDocumentView doc={doc} />;
}
