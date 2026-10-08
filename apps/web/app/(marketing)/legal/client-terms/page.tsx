import type { Metadata } from 'next';
import { defineLegalDocument } from '../../../../content/schema';
import json from '../../../../content/legal/client-terms.json';
import { LegalDocumentView } from '../../_components/legal';

/** S-16 Client terms and DPA, `/legal/client-terms`. Draft, not yet in force. */
export const pageId = 'S-16';

const doc = defineLegalDocument(json);

export const metadata: Metadata = { title: doc.title, description: doc.description };

export default function Page() {
  return <LegalDocumentView doc={doc} audience="labs" />;
}
