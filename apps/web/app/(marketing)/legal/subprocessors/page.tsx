import type { Metadata } from 'next';
import { defineLegalDocument } from '../../../../content/schema';
import json from '../../../../content/legal/subprocessors.json';
import { LegalDocumentView } from '../../_components/legal';

/** S-18 Subprocessors, `/legal/subprocessors`. Draft, not yet in force. */
export const pageId = 'S-18';

const doc = defineLegalDocument(json);

export const metadata: Metadata = { title: doc.title, description: doc.description };

export default function Page() {
  return <LegalDocumentView doc={doc} />;
}
