import type { Metadata } from 'next';
import Link from 'next/link';
import { Button, Card, Gate, PageHeader, Table, Td, Th, formatDate } from '@pantheons/ui';
import { GetInvoice } from '@pantheons/contracts/labs';
import { runQuery } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import { requireLabActor, stepUpHref } from '../../_labs/server';
import { t, tDynamic } from '../../_labs/messages';
import { Money, Outcome, Status, Unavailable, type Search } from '../../_labs/parts';

/**
 * L-22 (detail) Invoice, `/billing/:invoiceId` (13 §2.2 `invoices`, `invoice_lines`). Lines by type, including
 * rework carried at our cost as a zero-cost line and wind-down pay with the SOW clause it comes from (C2). Lines
 * never name a practitioner or carry a per-person amount; the only people figure is a count band.
 */
export const pageId = 'L-22';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-22.invoice.title') };

export default async function Page({ params, searchParams }: { params: Promise<{ invoiceId: string }>; searchParams: Promise<Search> }) {
  const { invoiceId } = await params;
  const sp = await searchParams;
  const { actor, view } = await requireLabActor(`/billing/${invoiceId}`);
  const result = await runQuery(GetInvoice, actor, { invoiceId });
  const title = t('L-22.invoice.title');

  if (!result.ok) {
    return (
      <LabSurfaceShell title={title} currentHref="/billing">
        <PageHeader title={title} />
        <Unavailable
          stepUp={stepUpHref(view, `/billing/${invoiceId}`)}
          title={t('L-22.invoice.unavailable')}
          primary={<Button href="/billing">{t('L-22.header.title')}</Button>}
          secondary={<Link href="/">{t('L-01.header.title')}</Link>}
        />
      </LabSurfaceShell>
    );
  }

  const { invoice, lines, payments, billingEntityName } = result.value;

  return (
    <LabSurfaceShell title={title} currentHref="/billing">
      <PageHeader
        title={invoice.invoiceNumber ?? t('L-22.invoices.draftNumber')}
        eyebrow={tDynamic(`component.invoiceKind.${invoice.kind}`, 'component.invoiceKind.other')}
        lede={t('L-22.invoice.deck', { from: formatDate(invoice.periodStartOn), to: formatDate(invoice.periodEndOn) })}
        breadcrumbs={[{ label: t('L-22.header.title'), href: '/billing' }, { label: title }]}
        action={invoice.hostedInvoiceUrl ? <Button href={invoice.hostedInvoiceUrl} variant="secondary">{t('L-22.invoice.hosted')}</Button> : undefined}
      />
      <Outcome sp={sp} />

      <Card title={t('L-22.invoice.summary')} headingLevel={2}>
        <dl className="pa-labs-notice">
          <div>
            <dt className="pa-labs-meta">{t('L-22.invoices.status')}</dt>
            <dd>
              <Status value={invoice.status} />
            </dd>
          </div>
          <div>
            <dt className="pa-labs-meta">{t('L-22.invoice.entity')}</dt>
            <dd>{billingEntityName}</dd>
          </div>
          <div>
            <dt className="pa-labs-meta">{t('L-22.invoice.subtotal')}</dt>
            <dd>
              <Money minor={invoice.subtotalMinor} currency={invoice.currency} />
            </dd>
          </div>
          <div>
            <dt className="pa-labs-meta">{t('L-22.invoice.tax')}</dt>
            <dd>
              <Money minor={invoice.taxMinor} currency={invoice.currency} />
            </dd>
          </div>
          <div>
            <dt className="pa-labs-meta">{t('L-22.invoices.total')}</dt>
            <dd>
              <Money minor={invoice.totalMinor} currency={invoice.currency} />
            </dd>
          </div>
          <div>
            <dt className="pa-labs-meta">{t('L-22.invoice.paid')}</dt>
            <dd>
              <Money minor={invoice.amountPaidMinor} currency={invoice.currency} />
            </dd>
          </div>
          {invoice.dueOn ? (
            <div>
              <dt className="pa-labs-meta">{t('L-22.invoices.due')}</dt>
              <dd>{formatDate(invoice.dueOn)}</dd>
            </div>
          ) : null}
        </dl>
        <p className="pa-labs-meta">{invoice.pdfAvailable ? t('L-22.invoice.pdfReady') : t('L-22.invoice.pdfPending')}</p>
      </Card>

      <Card title={t('L-22.invoice.lines')} headingLevel={2}>
        {lines.length === 0 ? (
          <p className="pa-labs-meta">{t('L-22.invoice.noLines')}</p>
        ) : (
          <Table caption={t('L-22.invoice.lines')} captionHidden>
            <thead>
              <tr>
                <Th>{t('L-22.invoice.lineType')}</Th>
                <Th>{t('L-22.invoice.lineProject')}</Th>
                <Th>{t('L-22.invoice.lineQuantity')}</Th>
                <Th>{t('L-22.invoice.lineAmount')}</Th>
                <Th>{t('L-22.invoice.lineClause')}</Th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.lineId}>
                  <Td>
                    {tDynamic(`component.lineType.${l.lineType}`, 'component.lineType.other')}
                    {l.isZeroCost ? <span className="pa-labs-meta"> · {t('L-22.invoice.zeroCost')}</span> : null}
                  </Td>
                  <Td>{l.projectName}</Td>
                  <Td>
                    {l.quantity} <span className="pa-labs-meta">{tDynamic(`component.quantityUnit.${l.quantityUnit}`, 'component.quantityUnit.other')}</span>
                  </Td>
                  <Td>
                    <Money minor={l.amountMinor} currency={invoice.currency} />
                  </Td>
                  <Td>{l.sowClauseKey ?? '–'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <p className="pa-labs-meta">{t('L-22.invoices.noPerPerson')}</p>
      </Card>

      {payments.length > 0 ? (
        <Card title={t('L-22.invoice.payments')} headingLevel={2}>
          <ul className="pa-labs-timeline">
            {payments.map((p, i) => (
              <li key={`${p.receivedAt}-${i}`} className="pa-labs-timeline__item">
                <time dateTime={p.receivedAt}>{formatDate(p.receivedAt)}</time> ·{' '}
                <Money minor={p.amountMinor} currency={invoice.currency} /> ·{' '}
                {tDynamic(`component.paymentMethod.${p.method}`, 'component.paymentMethod.other')}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card title={t('L-22.invoice.payIndependence')} headingLevel={2}>
        <Gate
          commitment="C5"
          gateKey="c5.pay_independent_of_client_payment"
          as="div"
          live={<p>{t('L-22.invoice.payIndependenceLive')}</p>}
          prelive={<p>{t('L-22.invoice.payIndependencePrelive')}</p>}
        />
      </Card>
    </LabSurfaceShell>
  );
}
