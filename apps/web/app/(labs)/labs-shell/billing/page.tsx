import type { Metadata } from 'next';
import Link from 'next/link';
import { Banner, Button, Card, EmptyState, Field, Input, PageHeader, Table, Td, Th, formatDate, formatMoney, type CurrencyCode } from '@pantheons/ui';
import { GetBillingSummary, ListInvoices } from '@pantheons/contracts/labs';
import { runQuery } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import { requireLabActor, stepUpHref } from '../_labs/server';
import { setProjectBillingRefAction } from '../_labs/actions';
import { t, tDynamic } from '../_labs/messages';
import { Figure, Figures, Money, Outcome, Status, Unavailable, type Search } from '../_labs/parts';

/**
 * L-22 Billing and invoices, `/billing` (13 §4.13). Spend tiles, the invoice list with its line types, and the
 * billing details with a purchase order per project. There is no per-practitioner amount or name anywhere on this
 * page or in the data behind it (X10): invoice lines carry a count band at most.
 */
export const pageId = 'L-22';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-22.header.title') };

export default async function Page({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const { actor, view } = await requireLabActor('/billing');
  const [summaryResult, invoicesResult] = await Promise.all([runQuery(GetBillingSummary, actor, {}), runQuery(ListInvoices, actor, {})]);
  const title = t('L-22.header.title');

  if (!summaryResult.ok) {
    return (
      <LabSurfaceShell title={title} currentHref="/billing">
        <PageHeader title={title} />
        <Unavailable
          stepUp={stepUpHref(view, '/billing')}
          title={t('L-22.unavailable.title')}
          primary={<Button href="/billing">{t('component.unavailable.retry')}</Button>}
          secondary={<Link href="/">{t('L-01.header.title')}</Link>}
        />
      </LabSurfaceShell>
    );
  }

  const summary = summaryResult.value;
  const invoices = invoicesResult.ok ? invoicesResult.value.invoices : [];
  const currency = summary.currency;

  return (
    <LabSurfaceShell title={title} currentHref="/billing">
      <PageHeader title={title} lede={t('L-22.header.deck')} breadcrumbs={[{ label: t('L-01.header.title'), href: '/' }, { label: title }]} />
      <Outcome sp={sp} />

      {summary.overdueCount > 0 ? (
        <Banner tone="notice" title={t('L-22.overdue.title')}>
          {t('L-22.overdue.body', { count: summary.overdueCount })}
        </Banner>
      ) : null}

      {currency === null ? (
        <Card title={t('L-22.spend.title')} headingLevel={2}>
          <p className="pa-labs-meta">{t('L-22.spend.noCurrency')}</p>
        </Card>
      ) : (
        <Figures four>
          <Figure label={t('L-22.tiles.thisMonth')} value={formatMoney(summary.thisMonthMinor, currency as CurrencyCode)} meta={t('L-22.tiles.thisMonthMeta')} />
          <Figure label={t('L-22.tiles.committed')} value={formatMoney(summary.committedMinor, currency as CurrencyCode)} meta={t('L-22.tiles.committedMeta')} />
          <Figure label={t('L-22.tiles.invoiced')} value={formatMoney(summary.invoicedMinor, currency as CurrencyCode)} meta={t('L-22.tiles.invoicedMeta')} />
          <Figure
            label={t('L-22.tiles.remaining')}
            value={summary.remainingMinor === null ? null : formatMoney(summary.remainingMinor, currency as CurrencyCode)}
            meta={t('L-22.tiles.remainingMeta')}
          />
        </Figures>
      )}

      {summary.byProjectMonth.length > 0 && currency !== null ? (
        <Card title={t('L-22.byProject.title')} headingLevel={2}>
          <Table caption={t('L-22.byProject.title')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('L-22.byProject.project')}</Th>
                <Th>{t('L-22.byProject.month')}</Th>
                <Th>{t('L-22.byProject.amount')}</Th>
              </tr>
            </thead>
            <tbody>
              {summary.byProjectMonth.map((row) => (
                <tr key={`${row.projectId}-${row.month}`}>
                  <Td>{row.projectName}</Td>
                  <Td>{row.month}</Td>
                  <Td>
                    <Money minor={row.amountMinor} currency={currency} />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      ) : null}

      <Card title={t('L-22.invoices.title')} headingLevel={2}>
        {invoices.length === 0 ? (
          <EmptyState title={t('L-22.invoices.empty')} next={t('L-22.invoices.emptyNext')} icon="pay" />
        ) : (
          <Table caption={t('L-22.invoices.title')} captionHidden>
            <thead>
              <tr>
                <Th>{t('L-22.invoices.number')}</Th>
                <Th>{t('L-22.invoices.period')}</Th>
                <Th>{t('L-22.invoices.kind')}</Th>
                <Th>{t('L-22.invoices.total')}</Th>
                <Th>{t('L-22.invoices.status')}</Th>
                <Th>{t('L-22.invoices.due')}</Th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((inv) => (
                <tr key={inv.invoiceId}>
                  <Td>
                    <Link href={`/billing/${inv.invoiceId}`}>{inv.invoiceNumber ?? t('L-22.invoices.draftNumber')}</Link>
                  </Td>
                  <Td>
                    {formatDate(inv.periodStartOn)} – {formatDate(inv.periodEndOn)}
                  </Td>
                  <Td>{tDynamic(`component.invoiceKind.${inv.kind}`, 'component.invoiceKind.other')}</Td>
                  <Td>
                    <Money minor={inv.totalMinor} currency={inv.currency} />
                  </Td>
                  <Td>
                    <Status value={inv.status} />
                  </Td>
                  <Td>{inv.dueOn ? formatDate(inv.dueOn) : '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <p className="pa-labs-meta">{t('L-22.invoices.noPerPerson')}</p>
      </Card>

      <div className="pa-labs-layout pa-labs-layout--rail">
        <Card title={t('L-22.details.title')} headingLevel={2}>
          {summary.account === null ? (
            <p className="pa-labs-meta">{t('L-22.details.empty')}</p>
          ) : (
            <dl className="pa-labs-notice">
              <div>
                <dt className="pa-labs-meta">{t('L-22.details.entity')}</dt>
                <dd>{summary.account.billingEntityName}</dd>
              </div>
              <div>
                <dt className="pa-labs-meta">{t('L-22.details.terms')}</dt>
                <dd>{t('L-22.details.termsValue', { days: summary.account.paymentTermsDays })}</dd>
              </div>
              <div>
                <dt className="pa-labs-meta">{t('L-22.details.currency')}</dt>
                <dd>{summary.account.defaultCurrency}</dd>
              </div>
              <div>
                <dt className="pa-labs-meta">{t('L-22.details.contacts')}</dt>
                <dd>{summary.account.billingContactEmails.length}</dd>
              </div>
              {summary.account.taxIdLast4 ? (
                <div>
                  <dt className="pa-labs-meta">{t('L-22.details.taxId')}</dt>
                  <dd>{t('L-22.details.taxIdValue', { last4: summary.account.taxIdLast4 })}</dd>
                </div>
              ) : null}
              {summary.account.paymentMethodSummary ? (
                <div>
                  <dt className="pa-labs-meta">{t('L-22.details.method')}</dt>
                  <dd>{summary.account.paymentMethodSummary}</dd>
                </div>
              ) : null}
            </dl>
          )}
        </Card>

        <Card title={t('L-22.po.title')} headingLevel={2}>
          {summary.projects.length === 0 ? (
            <p className="pa-labs-meta">{t('L-22.po.empty')}</p>
          ) : (
            summary.projects.map((p) => (
              <form key={p.projectId} action={setProjectBillingRefAction} className="pa-labs-form">
                <input type="hidden" name="projectId" value={p.projectId} />
                <input type="hidden" name="lockVersion" value={p.lockVersion} />
                <Field label={t('L-22.po.label', { project: p.name })} hint={t('L-22.po.hint')} showOptional>
                  <Input name="poNumber" defaultValue={p.poNumber ?? ''} maxLength={100} />
                </Field>
                <Button type="submit" variant="secondary">
                  {t('L-22.po.submit')}
                </Button>
              </form>
            ))
          )}
        </Card>
      </div>
    </LabSurfaceShell>
  );
}
