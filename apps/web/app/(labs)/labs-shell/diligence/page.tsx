import type { Metadata } from 'next';
import { ListDiligenceDocuments, ListDocumentRequests, type DiligenceCategory } from '@pantheons/contracts/content';
import {
  Banner, Button, Card, Checkbox, ChoiceGroup, EmptyState, Field, formatDate, Input, PageHeader, Select,
  StatusChip, Table, Td, Th,
} from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import { t } from '../../../(marketing)/_content/messages';
import { requestDiligenceDocumentsAction, subscribeOwnershipAction } from './_actions';

/**
 * L-26 Diligence pack, `/diligence` on the labs host (23 §9).
 *
 * Three things, in the order a procurement or security reviewer needs them:
 *   1. the document library, every row with its TRUE status in words and how to get it — public documents open
 *      straight away, `signed_in_lab` rows are listed for any active lab member, `nda_request` rows say so, and a
 *      pending row says when it is expected (C16, D-14). Nothing here claims a certification we do not hold: the
 *      `UploadDiligenceDocument` guard refuses a status line the Commitment Register does not support (CNT-9).
 *   2. ownership and independence, with the published disclosure when it exists and the opt-in to be told when it
 *      changes (every org admin is told automatically; this is the opt-in for everyone else, 23 §2.2, §4.8).
 *   3. your organisation's requests, with the date we answer by, and the form to file a new one. An NDA document
 *      is released only after the NDA is signed, by signed URL, with an audit record you can see in L-19 (CNT-10).
 */
export const pageId = 'L-26';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-26.header.title') };

const LIBRARY_CATEGORIES: readonly DiligenceCategory[] = [
  'security_attestation', 'segregation', 'subprocessors', 'insurance', 'classification_opinion',
  'practitioner_agreement', 'ip_provenance', 'authenticity_policy', 'ai_act_support', 'open_ledger', 'policy',
  'questionnaire_prefill',
];
const OWNERSHIP_CATEGORIES: readonly DiligenceCategory[] = ['ownership', 'governance', 'exclusivity', 'litigation'];

const ACCESS_LABEL = {
  public: 'component.diligenceList.accessPublic',
  signed_in_lab: 'component.diligenceList.accessSignedInLab',
  nda_request: 'component.diligenceList.accessNdaRequest',
  on_call: 'component.diligenceList.accessOnCall',
} as const;

const REQUEST_TYPE_LABEL = {
  documents: 'L-26.requests.typeDocuments',
  questionnaire: 'L-26.requests.typeQuestionnaire',
  diligence_call: 'L-26.requests.typeDiligenceCall',
} as const;

const REQUEST_STATUS_LABEL = {
  submitted: 'L-26.requests.statusSubmitted',
  nda_pending: 'L-26.requests.statusNdaPending',
  in_progress: 'L-26.requests.statusInProgress',
  fulfilled: 'L-26.requests.statusFulfilled',
  declined: 'L-26.requests.statusDeclined',
  withdrawn: 'L-26.requests.statusWithdrawn',
} as const;

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor } = await requireActor('/diligence');
  const sp = await searchParams;
  const first = (name: string): string | null => (typeof sp[name] === 'string' ? (sp[name] as string) : null);
  const requestRef = first('request');
  const subscribeState = first('subscribe');
  const errorCode = first('error');
  const zone = actor.timeZone;

  const [library, ownership, requests] = await Promise.all([
    runQuery(ListDiligenceDocuments, actor, { category: null, categories: [...LIBRARY_CATEGORIES], includePending: true }),
    runQuery(ListDiligenceDocuments, actor, { category: null, categories: [...OWNERSHIP_CATEGORIES], includePending: true }),
    runQuery(ListDocumentRequests, actor, { labOrgId: null, openOnly: false, limit: 50 }),
  ]);
  const libraryItems = library.ok ? library.value.items : [];
  const ownershipItems = ownership.ok ? ownership.value.items : [];
  const ownershipCurrent = ownershipItems.find((i) => i.category === 'ownership' && i.status === 'current');
  const requestable = [...libraryItems, ...ownershipItems].filter((i) => i.status === 'current' && !i.isFileReadable);
  const needsNda = requestable.some((i) => i.accessMode === 'nda_request');
  const title = t('L-26.header.title');

  return (
    <LabSurfaceShell title={title} currentHref="/diligence">
      <PageHeader title={title} lede={t('L-26.header.description')} />

      {requestRef !== null ? <Banner tone="standing" live="polite">{t('component.documentRequest.submitted', { ref: requestRef, dueBy: dueLine(requests, requestRef, zone) })}</Banner> : null}
      {errorCode !== null ? <Banner tone="restricted" live="polite">{t('component.documentRequest.error')}</Banner> : null}
      {subscribeState === 'pending' ? <Banner tone="review" live="polite">{t('component.updateSubscription.pending')}</Banner> : null}
      {subscribeState === 'already' ? <Banner tone="review" live="polite">{t('component.updateSubscription.alreadyActive')}</Banner> : null}
      {subscribeState === 'error' ? <Banner tone="notice" live="polite">{t('component.updateSubscription.error')}</Banner> : null}

      {/* 1. The library. */}
      <Card title={t('L-26.library.title')} headingLevel={2}>
        <p>{t('L-26.library.intro')}</p>
        {!library.ok ? (
          <Banner tone="notice" live="polite">{t('component.diligenceList.unavailable')}</Banner>
        ) : libraryItems.length === 0 ? (
          <EmptyState title={t('component.diligenceList.empty')} icon="brief" />
        ) : (
          <DocumentTable items={libraryItems} zone={zone} />
        )}
      </Card>

      {/* 2. Ownership and independence. */}
      <Card title={t('L-26.ownership.title')} headingLevel={2}>
        <p>{t('L-26.ownership.intro')}</p>
        {ownershipCurrent === undefined ? (
          <EmptyState title={t('component.ownershipDisclosure.pending')} icon="brief" />
        ) : (
          <p>
            {ownershipCurrent.title}
            {ownershipCurrent.documentOn === null ? null : ` · ${t('component.ownershipDisclosure.dated', { date: formatDate(ownershipCurrent.documentOn, { timeZone: zone }) })}`}
            {` · ${ownershipCurrent.statusLine}`}
          </p>
        )}
        {ownershipItems.length > 0 ? <DocumentTable items={ownershipItems} zone={zone} /> : null}
        <form action={subscribeOwnershipAction} id="subscribe">
          <Field label={t('component.updateSubscription.ownershipLegend')} required>
            <Input name="email" type="email" autoComplete="email" required />
          </Field>
          <p>{t('component.updateSubscription.doubleOptIn')}</p>
          <Button type="submit" variant="secondary">{t('component.updateSubscription.submit')}</Button>
        </form>
      </Card>

      {/* 3. Your requests, then the form to file one. */}
      <Card title={t('L-26.requests.title')} headingLevel={2} id="requests">
        <p>{t('L-26.requests.intro')}</p>
        {!requests.ok ? (
          <Banner tone="notice" live="polite">{t('L-26.requests.unavailable')}</Banner>
        ) : requests.value.items.length === 0 ? (
          <EmptyState title={t('L-26.requests.empty')} icon="brief" />
        ) : (
          <Table caption={t('L-26.requests.title')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('L-26.requests.headRef')}</Th>
                <Th>{t('L-26.requests.headType')}</Th>
                <Th>{t('L-26.requests.headStatus')}</Th>
                <Th>{t('L-26.requests.headDue')}</Th>
                <Th>{t('L-26.requests.headItems')}</Th>
              </tr>
            </thead>
            <tbody>
              {requests.value.items.map((r) => (
                <tr key={r.documentRequestId}>
                  <Td>{r.ref}</Td>
                  <Td>{t(REQUEST_TYPE_LABEL[r.requestType])}</Td>
                  <Td>
                    <StatusChip tone={r.status === 'fulfilled' ? 'standing' : r.status === 'declined' ? 'restricted' : 'review'}>
                      {t(REQUEST_STATUS_LABEL[r.status])}
                    </StatusChip>
                    {r.declineReason === null ? null : ` · ${r.declineReason}`}
                  </Td>
                  <Td>
                    {formatDate(r.dueAt, { timeZone: zone })}
                    {r.isOverdue ? ` · ${t('L-26.requests.overdue')}` : null}
                  </Td>
                  <Td>{t('L-26.requests.itemsReleased', { released: r.releasedCount, items: r.itemCount })}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card title={t('L-26.new.title')} headingLevel={2} id="request">
        <p>{t('L-26.new.intro')}</p>
        {needsNda ? <Banner tone="notice" live="polite">{t('component.documentRequest.ndaNote')}</Banner> : null}
        {requestable.length === 0 ? (
          <EmptyState title={t('component.diligenceList.empty')} icon="brief" />
        ) : (
          <form action={requestDiligenceDocumentsAction}>
            <Field label={t('L-26.new.requestType')} required>
              <Select
                name="requestType"
                defaultValue="documents"
                options={[
                  { value: 'documents', label: t('L-26.requests.typeDocuments') },
                  { value: 'questionnaire', label: t('L-26.requests.typeQuestionnaire') },
                  { value: 'diligence_call', label: t('L-26.requests.typeDiligenceCall') },
                ]}
              />
            </Field>
            <ChoiceGroup legend={t('L-26.new.items')}>
              {requestable.map((item) => (
                <Checkbox
                  key={item.diligenceDocumentId}
                  name="document"
                  value={item.diligenceDocumentId}
                  label={`${item.title} · ${t(ACCESS_LABEL[item.accessMode])}`}
                />
              ))}
            </ChoiceGroup>
            <Field label={t('L-26.new.notes')} showOptional>
              <Input name="organisationName" maxLength={200} />
            </Field>
            <Button type="submit">{t('L-26.new.submit')}</Button>
          </form>
        )}
      </Card>
    </LabSurfaceShell>
  );
}

function DocumentTable({ items, zone }: { items: readonly { diligenceDocumentId: string; title: string; statusLine: string; accessMode: keyof typeof ACCESS_LABEL; status: 'pending' | 'current'; expectedOn: string | null; documentOn: string | null; jurisdiction: string | null; isFileReadable: boolean; fileId: string | null }[]; zone: string }) {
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
        {items.map((item) => (
          <tr key={item.diligenceDocumentId}>
            <Td>
              {item.isFileReadable && item.fileId !== null ? <a href={`/api/files/${item.fileId}`}>{item.title}</a> : item.title}
              {item.jurisdiction === null ? null : ` · ${t('component.diligenceList.jurisdiction', { code: item.jurisdiction })}`}
            </Td>
            <Td>
              {item.statusLine}
              {item.status === 'pending' && item.expectedOn !== null
                ? ` · ${t('component.diligenceList.expected', { date: formatDate(item.expectedOn, { timeZone: zone }) })}`
                : null}
            </Td>
            <Td>
              <StatusChip tone={item.accessMode === 'public' ? 'standing' : 'review'}>{t(ACCESS_LABEL[item.accessMode])}</StatusChip>
            </Td>
            <Td>{item.documentOn === null ? '—' : formatDate(item.documentOn, { timeZone: zone })}</Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

/** The date we answer by, for the "request received" line; blank when the list could not be read. */
function dueLine(requests: Awaited<ReturnType<typeof runQuery<typeof ListDocumentRequests>>>, ref: string, zone: string): string {
  if (!requests.ok) return '—';
  const found = requests.value.items.find((r) => r.ref === ref);
  return found === undefined ? '—' : formatDate(found.dueAt, { timeZone: zone });
}
