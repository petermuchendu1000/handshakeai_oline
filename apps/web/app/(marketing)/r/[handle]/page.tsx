import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge, Card, EmptyState, PageHeader, formatDate } from '@pantheons/ui';
import { GetPublicRecord } from '@pantheons/contracts/record';
import type { ActorContext } from '@pantheons/kernel';
import { runQuery } from '@/server/composition';
import { t } from '../_lib/messages';

/**
 * E-36 Public Practice Record, `/r/:handle` (marketing host, no shell rewrite). Public and pseudonymous by default:
 * the owner chooses the sections and whether the page is indexable (REC-6). Works with JavaScript off. There is no
 * blueprint page ID for the public Record, so it reuses E-36 (19 §9, reported).
 */
export const pageId = 'E-36';
export const dynamic = 'force-dynamic';

const anon = (): ActorContext => ({ kind: 'anonymous', userId: null, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' });

/**
 * Run a query, or answer null when it cannot run at all. `runQuery` throws while it is being called, inside
 * `getDb()`, rather than from the promise it returns, so a handle nobody holds answered 500 instead of the
 * "no such record" state below. A Practice Record that does not exist is a not-found, never a server error.
 */
async function attempt<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }): Promise<Metadata> {
  const { handle } = await params;
  const r = await attempt(() => runQuery(GetPublicRecord, anon(), { handle }));
  if (!r?.ok || r.value.state !== 'enabled' || !r.value.masthead) return { title: t('E-36.notFound'), robots: { index: false } };
  const name = r.value.masthead.holderName ?? r.value.masthead.recordRef;
  return { title: name, robots: { index: r.value.isIndexable, follow: r.value.isIndexable } };
}

export default async function Page({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  const r = await attempt(() => runQuery(GetPublicRecord, anon(), { handle }));

  if (!r?.ok || r.value.state === 'not_found') {
    return <main className="pa-container"><PageHeader title={t('E-36.notFound')} /><EmptyState title={t('E-36.notFound')} icon="info">{t('E-36.notFound.body')}</EmptyState></main>;
  }
  if (r.value.state === 'not_shared' || r.value.state === 'released') {
    return <main className="pa-container"><PageHeader title={t('E-36.notShared')} /><EmptyState title={t('E-36.notShared')} icon="info" /></main>;
  }
  if (r.value.state === 'redirect') {
    return <main className="pa-container"><EmptyState title={t('E-36.redirect')} icon="info" /></main>;
  }
  const m = r.value.masthead;
  const name = m?.holderName ?? m?.recordRef ?? handle;
  const showLevels = r.value.sections.includes('levels') || r.value.sections.includes('masthead');
  return (
    <main className="pa-container">
      <PageHeader title={name} eyebrow={m ? t('E-36.header.recordRef', { ref: m.recordRef }) : undefined} />
      {m && showLevels && m.fields.length > 0 ? (
        <Card title={t('E-36.levels')}>
          {/*
            * A level is an attained standing on the Record, not a status with an outstanding/settled axis, and
            * `StatusChip tone="standing"` gave every level, `practitioner` included, the success tick while the
            * label varied. Status colour stays reserved for Standing meaning (E-30), so the level renders as the
            * brass seal the blueprint specifies for Record entries (01 §"Record entry + seal"). This is the public
            * Record, so it has to match the signed-in twin (E-35, `app-shell/record/page.tsx`) exactly.
            */}
          <ul>
            {m.fields.map((f) => (
              <li key={f.fieldId}>
                <Badge variant="seal">{f.levelCode.replace(/_/g, ' ')}</Badge> {f.label ?? ''}
              </li>
            ))}
          </ul>
          {m.practitionerSince ? <p>{t('E-36.since', { date: formatDate(m.practitionerSince) })}</p> : null}
        </Card>
      ) : null}

      {m && m.credentials.length > 0 && r.value.sections.includes('credentials') ? (
        <Card title={t('E-36.credentials')}>
          <ul>{m.credentials.map((c) => <li key={c.credentialId}>{c.typeLabel}{c.verifiedOn ? ` · ${formatDate(c.verifiedOn)}` : ''}</li>)}</ul>
        </Card>
      ) : null}

      {r.value.entries.length > 0 ? (
        <Card title={t('E-35.section.entries')}>
          <ul>
            {r.value.entries.map((e) => (
              <li key={e.lineageId}>
                <strong>{e.title ?? e.sectorLabel ?? e.entryType}</strong>
                {e.role ? ` · ${e.role}` : ''}
                {e.startedOn ? ` · ${formatDate(e.startedOn)}${e.endedOn ? `–${formatDate(e.endedOn)}` : ''}` : ''}
                {e.verifyCode ? <> · <Link href={`/r/verify/${e.verifyCode}`}>{t('E-36.verify.title')}</Link></> : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <EmptyState title={t('E-35.empty')} icon="info" />
      )}

      {r.value.asOf ? <p className="pa-muted">{t('E-35.entry.asOf', { time: formatDate(r.value.asOf) })}</p> : null}
      <p><Link href="/r/verify">{t('E-36.verify.title')}</Link></p>
    </main>
  );
}
