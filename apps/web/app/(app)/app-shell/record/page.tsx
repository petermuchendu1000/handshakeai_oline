import type { Metadata } from 'next';
import Link from 'next/link';
import { Badge, Banner, Card, EmptyState, PageHeader, StatusChip, formatDate } from '@pantheons/ui';
import { GetRecord } from '@pantheons/contracts/record';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { t } from './_messages';

/**
 * E-35 Your Practice Record: levels, engagement and qualification entries (written from facts), sharing state and
 * reference letters. No pay figures on the Record (REC-3). A read page that works with JavaScript off.
 */
export const pageId = 'E-35';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-35.header.title') };

export default async function Page() {
  const { actor } = await requireActor('/record');
  const r = await runQuery(GetRecord, actor, {});
  const title = t('E-35.header.title');
  if (!r.ok) {
    return <AppSurfaceShell title={title} currentHref="/record"><PageHeader title={title} /><EmptyState title={t('E-35.empty')} icon="inbox" /></AppSurfaceShell>;
  }
  const v = r.value;
  return (
    <AppSurfaceShell title={title} currentHref="/record">
      <PageHeader title={title} lede={t('E-35.header.lede')} />
      {v.sharing.paused ? <Banner tone="review">{t('E-35.sharing.paused')}</Banner> : null}

      {v.masthead.fields.length > 0 ? (
        <Card title={t('E-35.section.levels')}>
          {/*
            * A level is an attained standing on the Record, not a status with an outstanding/settled axis, and
            * `StatusChip tone="standing"` gave every level — `practitioner` included — the success tick while the
            * label varied. Status colour stays reserved for Standing meaning (E-30), so the level renders as the
            * brass seal the blueprint specifies for Record entries (01 §"Record entry + seal").
            */}
          <ul>{v.masthead.fields.map((f) => <li key={f.fieldId}><Badge variant="seal">{f.levelCode.replace(/_/g, ' ')}</Badge> {f.label ?? ''}</li>)}</ul>
        </Card>
      ) : null}

      <Card title={t('E-35.section.entries')}>
        {v.entries.length === 0 ? (
          <EmptyState title={t('E-35.empty')} icon="inbox" />
        ) : (
          <ul>
            {v.entries.map((e) => (
              <li key={e.entryId}>
                <strong>{e.title ?? e.sectorLabel ?? e.entryType}</strong>
                {e.role ? ` · ${e.role}` : ''}
                {e.startedOn ? ` · ${formatDate(e.startedOn)}${e.endedOn ? `–${formatDate(e.endedOn)}` : ''}` : ''}
                {' '}<StatusChip tone="neutral">{t(`E-35.sharing.${e.visibility}` as 'E-35.sharing.private')}</StatusChip>
                {e.underReview ? <> <StatusChip tone="review">{t('E-35.entry.underReview')}</StatusChip></> : null}
                {e.descriptionState === 'pending_client' ? <> <StatusChip tone="notice">{t('E-35.entry.pendingClient')}</StatusChip></> : null}
                {e.verifyCode ? <> · <Link href={`/r/verify/${e.verifyCode.code}`}>{t('E-36.verify.title')}</Link></> : null}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {v.letters.length > 0 ? (
        <Card title={t('E-35.section.letters')}>
          <ul>{v.letters.map((l) => <li key={l.letterId}>{l.purpose}{l.signedAt ? ` · ${formatDate(l.signedAt)}` : ''}</li>)}</ul>
        </Card>
      ) : null}

      <Card title={t('E-35.section.sharing')}>
        <p>{t(`E-35.sharing.${v.sharing.defaultVisibility}` as 'E-35.sharing.private')}</p>
        <p><Link href="/record/sharing">{t('E-35.cta.manageSharing')}</Link></p>
        <p><Link href="/record/help">{t('E-35.cta.somethingWrong')}</Link></p>
      </Card>
    </AppSurfaceShell>
  );
}
