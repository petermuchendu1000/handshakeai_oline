import type { Metadata } from 'next';
import { GetPayOverview, GetStatement } from '@pantheons/contracts/pay';
import { Banner, Button, Card, Checkbox, ChoiceGroup, EmptyState, Field, Input, MoneyAmount, PageHeader, Select, Textarea } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { t } from '../../_lib/messages';
import { openPayDisputeAction } from './actions';

/** E-32 Open a pay query, `/pay/disputes/new` (17 §4.9 OpenPayDispute). The form posts to the
 *  `openPayDisputeAction` Server Action and works with JavaScript off. A query never holds the lines.
 *  `?statement=<id>` picks the statement whose lines are offered; without it the most recent one is used. */
export const pageId = 'E-32';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-32.new.title') };

const CATEGORIES = ['time_wrong', 'rate_wrong', 'work_missing', 'held_amount', 'other'] as const;

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor } = await requireActor('/pay/disputes/new');
  const params = await searchParams;
  const asOne = (v: string | string[] | undefined): string | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
  const error = asOne(params['error']);
  const ref = asOne(params['ref']) ?? '';

  const overview = await runQuery(GetPayOverview, actor, {});
  const requested = asOne(params['statement']);
  const statementId = requested ?? (overview.ok ? (overview.value.recentStatements[0]?.statementId ?? null) : null);
  const statement = statementId ? await runQuery(GetStatement, actor, { statementId }) : null;
  const lines = statement?.ok ? statement.value.lines : [];
  const statementRef = statement?.ok ? (statement.value.statement?.ref ?? null) : null;

  return (
    <AppSurfaceShell title={t('E-32.new.title')} currentHref="/pay">
      <PageHeader title={t('E-32.new.title')} lede={t('E-32.new.lede')} />
      {error === 'PAY.NO_LINES' ? <Banner tone="notice" live="polite">{t('E-32.new.selectOne')}</Banner> : null}
      {error && error !== 'PAY.NO_LINES' ? <Banner tone="restricted" live="assertive">{t('E-32.new.failed', { ref })}</Banner> : null}
      <Card title={t('E-32.new.title')} headingLevel={2}>
        {lines.length === 0 ? (
          <EmptyState title={t('E-32.new.noLines')}>{t('E-32.new.noLinesBody')}</EmptyState>
        ) : (
          <form action={openPayDisputeAction}>
            {statementId ? <input type="hidden" name="statementId" value={statementId} /> : null}
            <ChoiceGroup legend={t('E-32.new.lines')} hint={statementRef ? `${t('E-32.new.statement')} ${statementRef} · ${t('E-32.new.linesHint')}` : t('E-32.new.linesHint')} required>
              {lines.map((line) => (
                <Checkbox
                  key={line.payLineId}
                  name="lineId"
                  value={line.payLineId}
                  label={
                    <>
                      {t('E-32.new.line')} {line.lineNo} · {line.workDateOn} ·{' '}
                      <MoneyAmount amountMinor={line.amountMinor} currency={statement?.ok ? (statement.value.statement?.currency ?? 'USD') : 'USD'} font="mono" />
                    </>
                  }
                />
              ))}
            </ChoiceGroup>
            <Field label={t('E-32.new.category')}>
              <Select name="category" defaultValue="time_wrong" options={CATEGORIES.map((c) => ({ value: c, label: t(`E-32.new.cat.${c}` as never) }))} />
            </Field>
            <Field label={t('E-32.new.expected')} showOptional>
              <Input name="expectedAmountMinor" inputMode="numeric" pattern="[0-9]*" />
            </Field>
            <Field label={t('E-32.new.detail')} required>
              <Textarea name="detail" required minLength={10} maxLength={4000} />
            </Field>
            <Button type="submit">{t('E-32.new.submit')}</Button>
          </form>
        )}
        <p>{t('E-32.new.note')}</p>
      </Card>
    </AppSurfaceShell>
  );
}
