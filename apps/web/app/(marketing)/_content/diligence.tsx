/**
 * Shared data loaders for module 23's diligence surfaces: the L-26 pack, M-31's ownership documents and M-32's
 * policy library and attestation status. One query, `content.ListDiligenceDocuments`, answers all three; visibility
 * is RLS, so the same component shows a lab member more rows than an anonymous visitor without asking who is who.
 *
 * Every row states its true status in words (C16, D-14) and never offers a file it may not hand out: a public
 * current document links straight away, anything else says how to get it, and a pending row says when it is
 * expected. When the query cannot be answered the section says so instead of rendering an empty library (M §0.4).
 */
import { Badge, Banner, EmptyState, formatDate, Link, Table, Td, Th } from '@pantheons/ui';
import { ListDiligenceDocuments, type DiligenceCategory } from '@pantheons/contracts/content';
import type { ActorContext } from '@pantheons/kernel';
import { runQuery } from '@/server/composition';
import { previewDiligence } from '../_lib/diligence-preview';
import { t } from './messages';

export type DiligenceRow = {
  diligenceDocumentId: string;
  seriesKey: string;
  category: DiligenceCategory;
  title: string;
  versionLabel: string;
  documentOn: string | null;
  statusLine: string;
  accessMode: 'public' | 'signed_in_lab' | 'nda_request' | 'on_call';
  jurisdiction: string | null;
  expectedOn: string | null;
  status: 'pending' | 'current';
  isFileReadable: boolean;
  fileId: string | null;
};

export type DiligenceLibrary =
  | { readonly available: true; readonly items: readonly DiligenceRow[] }
  | { readonly available: false };

export async function loadDiligence(actor: ActorContext, categories: readonly DiligenceCategory[] = []): Promise<DiligenceLibrary> {
  // `runQuery` throws while it is being called, not from the promise it returns, so with no database the throw
  // escaped both pages and they 500ed rather than reaching the "unavailable" state written below. In a preview
  // build the seeded library answers instead.
  try {
    const answer = await runQuery(ListDiligenceDocuments, actor, { category: null, categories: [...categories], includePending: true });
    if (answer.ok) return { available: true, items: answer.value.items };
  } catch {
    // fall through to the preview library, then to "unavailable"
  }
  const preview = previewDiligence(categories);
  return preview === null ? { available: false } : { available: true, items: preview.items };
}

/** The library could not be read: say so plainly rather than render an empty one (M §0.4). */
function Unavailable() {
  return <Banner tone="review" title={t('component.diligenceList.unavailable')} live="polite" />;
}

const ACCESS_LABEL: Readonly<Record<DiligenceRow['accessMode'], string>> = {
  public: 'component.diligenceList.accessPublic',
  signed_in_lab: 'component.diligenceList.accessSignedInLab',
  nda_request: 'component.diligenceList.accessNdaRequest',
  on_call: 'component.diligenceList.accessOnCall',
};

/** The checklist table of L-26, M-31 and M-32. Renders with JavaScript off: it is a table and links. */
export function DiligenceList({ library, timeZone = 'UTC' }: { library: DiligenceLibrary; timeZone?: string }) {
  if (!library.available) return <Unavailable />;
  if (library.items.length === 0) return <EmptyState title={t('component.diligenceList.empty')} icon="brief" />;
  return (
    <Table caption={t('component.diligenceList.caption')} captionHidden density="compact">
      <thead>
        <tr>
          <Th>{t('component.diligenceList.headDocument')}</Th>
          <Th>{t('component.diligenceList.headStatus')}</Th>
          <Th>{t('component.diligenceList.headAccess')}</Th>
          <Th>{t('component.diligenceList.headDated')}</Th>
        </tr>
      </thead>
      <tbody>
        {library.items.map((item) => (
          <tr key={item.diligenceDocumentId}>
            <Td>
              {item.isFileReadable && item.fileId !== null ? (
                <Link href={`/api/files/${item.fileId}`}>{item.title}</Link>
              ) : (
                item.title
              )}
              {item.jurisdiction === null ? null : ` · ${t('component.diligenceList.jurisdiction', { code: item.jurisdiction })}`}
            </Td>
            <Td>
              {item.statusLine}
              {item.status === 'pending' && item.expectedOn !== null
                ? ` · ${t('component.diligenceList.expected', { date: formatDate(item.expectedOn, { timeZone }) })}`
                : null}
            </Td>
            <Td>
              {/*
                * How a document can be reached is a category, not a status: there is no outstanding/settled axis
                * to colour. `StatusChip tone="standing"` put the success tick on "Open to anyone" while the row's
                * real state ("audit not started") sat beside it in plain text, so the one coloured thing in the
                * row was the one thing that was not a status. Status colour stays reserved for Standing meaning.
                */}
              <Badge>{t(ACCESS_LABEL[item.accessMode] as never)}</Badge>
            </Td>
            <Td>{item.documentOn === null ? '–' : formatDate(item.documentOn, { timeZone })}</Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

/**
 * The ownership disclosure row for M-31, M-24 and L-26. Nothing is stated about who owns the company until the
 * disclosure document exists: until then the section says plainly that it is not published yet (C16, M-24).
 */
export function OwnershipDisclosure({ library, timeZone = 'UTC' }: { library: DiligenceLibrary; timeZone?: string }) {
  if (!library.available) return <Unavailable />;
  const current = library.items.find((i) => i.category === 'ownership' && i.status === 'current' && i.isFileReadable);
  if (current === undefined) return <EmptyState title={t('component.ownershipDisclosure.pending')} icon="brief" />;
  return (
    <p>
      <Link href={`/api/files/${current.fileId}`}>{t('component.ownershipDisclosure.link')}</Link>
      {current.documentOn === null ? null : ` · ${t('component.ownershipDisclosure.dated', { date: formatDate(current.documentOn, { timeZone }) })}`}
      {` · ${current.statusLine}`}
    </p>
  );
}
