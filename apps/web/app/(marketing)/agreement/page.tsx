import type { Metadata } from 'next';
import { Banner } from '@pantheons/ui';
import { defineLegalDocument } from '../../../content/schema';
import json from '../../../content/legal/practitioner-agreement.json';
import { LegalDocumentView } from '../_components/legal';
import { firstParam, type SearchParams } from '../_components/sections';
import { t } from '@/i18n/messages';

/**
 * M-12 Practitioner agreement (plain contract), `/agreement`: the marketing-framed view of the
 * same source as S-15 `/legal/practitioner-agreement` (one source, `23` §9).
 * `?from=/briefs/<slug>` shows a return banner (the brief context is preserved).
 */
export const pageId = 'M-12';

const doc = defineLegalDocument(json);

export const metadata: Metadata = { title: doc.title, description: doc.description };

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const from = firstParam((await searchParams).from);
  const back = from && /^\/briefs\/[a-z0-9-]{1,80}$/.test(from) ? from : undefined;
  return (
    <LegalDocumentView
      doc={doc}
      pageId={pageId}
      audience="practitioners"
      framing="marketing"
      before={
        back ? (
          <Banner
            tone="info"
            action={
              <a href={back} className="pa-link pa-link--arrow">
                {t('component.agreement.back')} <span aria-hidden="true">→</span>
              </a>
            }
          >
            <p>{t('component.agreement.fromBrief')}</p>
          </Banner>
        ) : undefined
      }
    />
  );
}
