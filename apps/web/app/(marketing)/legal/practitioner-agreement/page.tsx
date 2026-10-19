import type { Metadata } from 'next';
import { defineLegalDocument } from '../../../../content/schema';
import json from '../../../../content/legal/practitioner-agreement.json';
import { LegalDocumentView } from '../../_components/legal';

/** S-15 Practitioner agreement (legal copy), `/legal/practitioner-agreement`. Draft, not yet in force. */
export const pageId = 'S-15';

const doc = defineLegalDocument(json);

export const metadata: Metadata = { title: doc.title, description: doc.description };

export default function Page() {
  return <LegalDocumentView doc={doc} audience="practitioners" />;
}
