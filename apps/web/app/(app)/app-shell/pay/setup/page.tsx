import type { Metadata } from 'next';
import { GetPaySetup } from '@pantheons/contracts/pay';
import { Banner, Button, Card, Checkbox, ChoiceGroup, EmptyState, Field, Input, PageHeader, Radio, StatusChip, Table, Td, Th } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { AppSurfaceShell } from '@/shells/surface-shells';
import { methodTone, taxTone } from '../_lib/tones';
import { t } from '../_lib/messages';
import { setupPayMethodAction, submitTaxFormAction } from './actions';

/** E-33 Pay setup, `/pay/setup` (17 §4.13, §5.2 GetPaySetup; C15, C20, D-29). Pick a rail, add a pay method and
 *  the tax form. Setup is never a precondition for earning — pay waits for you. The method and tax forms post to the
 *  `setupPayMethodAction` / `submitTaxFormAction` Server Actions (pay.setupPayoutMethodFlow and
 *  pay.submitTaxFormFlow). Both work JS-off. */
export const pageId = 'E-33';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('E-33.header.title') };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor } = await requireActor('/pay/setup');
  const params = await searchParams;
  const asOne = (v: string | string[] | undefined): string | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
  const notice = asOne(params['notice']);
  const error = asOne(params['error']);
  const ref = asOne(params['ref']) ?? '';

  const r = await runQuery(GetPaySetup, actor, {});
  const d = r.ok ? r.value : null;
  const countryCode = d?.countryCode ?? d?.payee?.countryCode ?? null;
  const activeRails = (d?.rails ?? []).filter((rail) => rail.status === 'active');
  const taxFormType = d?.taxFormNeeded?.formType ?? null;

  return (
    <AppSurfaceShell title={t('E-33.header.title')} currentHref="/pay">
      <PageHeader title={t('E-33.header.title')} lede={t('E-33.header.lede')} />
      {notice === 'method_pending' ? <Banner tone="notice" live="polite">{t('E-33.method.pending')}</Banner> : null}
      {notice === 'tax_submitted' ? <Banner tone="standing" live="polite">{t('E-33.tax.submitted')}</Banner> : null}
      {error ? <Banner tone="restricted" live="assertive">{t('E-33.tax.failed', { ref })}</Banner> : null}

      <Card title={t('E-33.readiness.title')} headingLevel={2}>
        {!d ? <EmptyState title={t('E-33.readiness.loading')} /> : (
          <>
            <StatusChip tone={d.readiness.ready ? 'standing' : 'notice'}>{d.readiness.ready ? t('E-33.readiness.ready') : t('E-33.readiness.incomplete')}</StatusChip>
            {d.readiness.missing.length > 0 ? <ul>{d.readiness.missing.map((m) => <li key={m}>{t(`E-33.readiness.missing.${m}` as never)}</li>)}</ul> : null}
            <p>{t('E-33.readiness.waits')}</p>
          </>
        )}
      </Card>

      <Card title={t('E-33.rails.title')} headingLevel={2}>
        {!d || d.rails.length === 0 ? (
          <EmptyState title={t('E-33.rails.empty')}>{t('E-33.rails.emptyBody')}</EmptyState>
        ) : (
          <Table caption={t('E-33.rails.title')} captionHidden density="compact">
            <thead><tr><Th>{t('E-33.rails.rail')}</Th><Th>{t('E-33.rails.currency')}</Th><Th>{t('E-33.rails.speed')}</Th></tr></thead>
            <tbody>
              {d.rails.map((rail) => (
                <tr key={rail.payRailId}><Td>{rail.rail}</Td><Td>{rail.payoutCurrency}</Td><Td>{rail.speedMinBusinessDays}–{rail.speedMaxBusinessDays}d</Td></tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card title={t('E-33.method.title')} headingLevel={2}>
        {d?.methods.length ? (
          <Table caption={t('E-33.method.title')} captionHidden density="compact">
            <thead><tr><Th>{t('E-33.method.hint')}</Th><Th>{t('E-33.method.status')}</Th></tr></thead>
            <tbody>{d.methods.map((m) => <tr key={m.payoutMethodId}><Td>{m.displayHint ?? `${m.rail} · ${m.payoutCurrency}`}</Td><Td><StatusChip tone={methodTone(m.status)}>{m.status}</StatusChip></Td></tr>)}</tbody>
          </Table>
        ) : <EmptyState title={t('E-33.method.empty')} />}
        {activeRails.length > 0 && countryCode ? (
          <form action={setupPayMethodAction}>
            <input type="hidden" name="countryCode" value={countryCode} />
            <ChoiceGroup legend={t('E-33.method.choose')} hint={t('E-33.method.handoff')} required>
              {activeRails.map((rail, index) => (
                <Radio
                  key={rail.payRailId}
                  name="payRailId"
                  value={rail.payRailId}
                  defaultChecked={index === 0}
                  label={`${rail.rail} · ${rail.payoutCurrency} · ${rail.speedMinBusinessDays}–${rail.speedMaxBusinessDays}d`}
                />
              ))}
            </ChoiceGroup>
            <Button type="submit">{t('E-33.method.continue')}</Button>
          </form>
        ) : null}
        {d?.methodChangeHoldHours ? <p>{t('E-33.method.hold', { hours: d.methodChangeHoldHours })}</p> : null}
      </Card>

      <Card title={t('E-33.tax.title')} headingLevel={2}>
        {d?.taxProfile ? (
          <p>{d.taxProfile.formType.toUpperCase()} · <StatusChip tone={taxTone(d.taxProfile.status)}>{d.taxProfile.status}</StatusChip></p>
        ) : d?.taxFormNeeded ? (
          <p>{t('E-33.tax.needed', { form: d.taxFormNeeded.formType.toUpperCase() })}</p>
        ) : <EmptyState title={t('E-33.tax.empty')} />}
        <p>{t('E-33.tax.note')}</p>
        {taxFormType === 'w8ben' && d?.taxFormNeeded?.collectedVia === 'in_app' ? (
          <form action={submitTaxFormAction}>
            <h3>{t('E-33.tax.formTitle')}</h3>
            <p>{t('E-33.tax.summary')}</p>
            <Field label={t('E-33.tax.name')} required><Input name="name" required maxLength={200} autoComplete="name" /></Field>
            <Field label={t('E-33.tax.citizenship')} required><Input name="countryOfCitizenship" required minLength={2} maxLength={2} pattern="[A-Za-z]{2}" /></Field>
            <Field label={t('E-33.tax.dateOfBirth')} required><Input name="dateOfBirth" type="date" required /></Field>
            <Field label={t('E-33.tax.permanentAddress')} required><Input name="permanentAddress" required maxLength={400} /></Field>
            <Field label={t('E-33.tax.mailingAddress')} showOptional><Input name="mailingAddress" maxLength={400} /></Field>
            <Field label={t('E-33.tax.foreignTin')} showOptional><Input name="foreignTin" maxLength={60} /></Field>
            <Checkbox name="foreignTinNotRequired" label={t('E-33.tax.foreignTinNotRequired')} />
            <Field label={t('E-33.tax.usTin')} showOptional><Input name="usTin" maxLength={60} /></Field>
            <Field label={t('E-33.tax.treatyCountry')} showOptional><Input name="treatyCountry" maxLength={2} pattern="[A-Za-z]{2}" /></Field>
            <Field label={t('E-33.tax.treatyArticle')} showOptional><Input name="treatyArticle" maxLength={60} /></Field>
            <Field label={t('E-33.tax.signature')} required><Input name="signatureName" required minLength={2} maxLength={200} /></Field>
            <Button type="submit">{t('E-33.tax.submit')}</Button>
          </form>
        ) : null}
      </Card>
    </AppSurfaceShell>
  );
}
