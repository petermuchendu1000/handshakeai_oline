import type { Metadata } from 'next';
import { defineLegalDocument } from '../../../../content/schema';
import json from '../../../../content/legal/terms.json';
import { LegalDocumentView } from '../../_components/legal';

/** S-13 Terms of service, `/legal/terms`. Draft, not yet in force. */
export const pageId = 'S-13';

const doc = defineLegalDocument(json);

export const metadata: Metadata = { title: doc.title, description: doc.description };

export default function Page() {
  return <LegalDocumentView doc={doc} />;
}
