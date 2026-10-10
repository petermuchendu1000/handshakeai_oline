import type { Metadata } from 'next';
import Link from 'next/link';
import { Banner, Card, EmptyState, PageHeader, StatusChip, formatDate } from '@pantheons/ui';
import { VerifyCode } from '@pantheons/contracts/record';
import type { ActorContext } from '@pantheons/kernel';
import { runQuery } from '@/server/composition';
import { t } from '../../_lib/messages';

/**
 * E-36 verify surface, `/r/verify/:code` (19 §4.4). Anyone with a code checks it against our published Ed25519
 * signing keys: valid, superseded (a newer version is on file) or withdrawn. Public, pseudonymous, JS-off.
 */
export const pageId = 'E-36';
export const dynamic = 'force-dynamic';

const anon = (): ActorContext => ({ kind: 'anonymous', userId: null, correlationId: crypto.randomUUID(), locale: 'en', timeZone: 'UTC' });

export const metadata: Metadata = { title: t('E-36.verify.title'), robots: { index: false } };

const TONE: Record<string, 'standing' | 'review' | 'restricted' | 'neutral'> = { valid: 'standing', superseded: 'review', revoked: 'restricted' };
const MESSAGE: Record<string, string> = {
  valid: t('E-36.verify.valid'),
  superseded: t('E-36.verify.superseded'),
  revoked: t('E-36.verify.revoked'),
  not_found: t('E-36.verify.notFound'),
  unavailable: t('E-36.verify.notFound'),
  rate_limited: t('E-36.verify.notFound'),
};

export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const r = await runQuery(VerifyCode, anon(), { code });
  if (!r.ok) return <main className="pa-container"><PageHeader title={t('E-36.verify.title')} /><EmptyState title={t('E-36.verify.notFound')} icon="info" /></main>;
  const v = r.value;
  const tone = TONE[v.state] ?? 'neutral';
  return (
    <main className="pa-container">
      <PageHeader title={t('E-36.verify.title')} lede={t('E-36.verify.lede')} />
      <Banner tone={tone === 'neutral' ? 'info' : tone}>{MESSAGE[v.state] ?? t('E-36.verify.notFound')}</Banner>
      {v.state === 'valid' || v.state === 'superseded' ? (
        <Card title={v.holderName ?? v.recordRef ?? t('E-36.verify.title')}>
          <dl>
            {v.recordRef ? <><dt>{t('E-36.header.recordRef', { ref: '' })}</dt><dd>{v.recordRef}</dd></> : null}
            {v.issuedAt ? <><dt>{t('E-36.verify.issued', { date: '' })}</dt><dd>{formatDate(v.issuedAt)}</dd></> : null}
            {v.signingKeyRef ? <><dt>{t('E-36.verify.key')}</dt><dd className="pa-mono">{v.signingKeyRef}</dd></> : null}
            {v.fingerprint ? <><dt>{t('E-36.verify.fingerprint')}</dt><dd className="pa-mono">{v.fingerprint}</dd></> : null}
          </dl>
          <p><StatusChip tone={tone}>{v.state}</StatusChip></p>
          {v.state === 'superseded' && v.currentCode ? <p><Link href={`/r/verify/${v.currentCode}`}>{t('E-36.verify.superseded')}</Link></p> : null}
        </Card>
      ) : null}
      <p className="pa-muted"><Link href="/r/keys.json">keys.json</Link> · <Link href={`/r/verify/${code}.json`}>payload (JSON)</Link></p>
    </main>
  );
}
