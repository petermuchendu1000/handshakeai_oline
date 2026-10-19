import type { Metadata } from 'next';
import { defineLegalDocument } from '../../../../../content/schema';
import json from '../../../../../content/legal/privacy-practitioners.json';
import { LegalDocumentView } from '../../../_components/legal';
import { PrivacySwitch } from '../../../_components/privacy-switch';

/** S-14 Privacy notice (+ practitioner privacy), `/legal/privacy/practitioners`. Draft, not yet in force. */
export const pageId = 'S-14';

const doc = defineLegalDocument(json);

export const metadata: Metadata = { title: doc.title, description: doc.description };

export default function Page() {
  return <LegalDocumentView doc={doc} audience="practitioners" before={<PrivacySwitch current="practitioners" />} />;
}
