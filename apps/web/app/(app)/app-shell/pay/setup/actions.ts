'use server';

import { redirect } from 'next/navigation';
import { setupPayoutMethodFlow, submitTaxFormFlow } from '@pantheons/pay';
import { requireActor } from '@/server/actor';
import { payRuntime } from '@/server/pay-runtime';
import { getServerEnv } from '@/server/env';
import { checked, finish, practitionerIdOf, practitionerRefOf, str, strOrNull, withQuery } from '../_lib/server';

const PATH = '/pay/setup';

/** The absolute return and refresh URLs a hosted provider step comes back to (17 §4.13; E-33 vendor hand-off). */
function appOrigin(): string {
  const configured = process.env.APP_ORIGIN;
  if (configured && configured.trim().length > 0) return configured.trim();
  return getServerEnv().ENVIRONMENT === 'local' ? 'http://app.localhost:3000' : 'https://app.pantheonsai.com';
}

/**
 * E-33 "Set up": pay.setupPayoutMethodFlow creates the provider payee and records the method `pending_setup`, then we
 * send the practitioner to the provider's hosted step. With no credentials configured the FakeRail answers, so this
 * path is exercisable end to end locally without inventing a Stripe or Wise account (02 §3).
 */
export async function setupPayMethodAction(formData: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  const practitionerId = practitionerIdOf(actor);
  if (!practitionerId) redirect(withQuery(PATH, { error: 'PAY.FORBIDDEN' }));
  const origin = appOrigin();
  const result = await setupPayoutMethodFlow(payRuntime(), actor, {
    payRailId: str(formData, 'payRailId'),
    countryCode: str(formData, 'countryCode').toUpperCase(),
    practitionerRef: practitionerRefOf(practitionerId),
    returnUrl: `${origin}${PATH}?notice=method_pending`,
    refreshUrl: `${origin}${PATH}`,
  });
  if (!result.ok) return finish(result, actor, PATH, 'E-33');
  redirect(result.value.hostedUrl);
}

/**
 * E-33 "Sign and submit": pay.submitTaxFormFlow renders the W-8BEN, seals it to the files age recipient and records
 * the tax profile. Nothing typed here is stored in a column — the sealed PDF is the only copy (C15, R-078) — so with
 * no `FILES_AGE_RECIPIENT_V<n>` configured the sealer rejects and the practitioner is told, rather than the form
 * being stored in the clear.
 */
export async function submitTaxFormAction(formData: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  const practitionerId = practitionerIdOf(actor);
  if (!practitionerId) redirect(withQuery(PATH, { error: 'PAY.FORBIDDEN' }));
  const today = new Date().toISOString().slice(0, 10);
  const result = await submitTaxFormFlow(payRuntime(), actor, {
    practitionerId,
    practitionerRef: practitionerRefOf(practitionerId),
    w8ben: {
      name: str(formData, 'name'),
      countryOfCitizenship: str(formData, 'countryOfCitizenship').toUpperCase(),
      permanentAddress: str(formData, 'permanentAddress'),
      mailingAddress: strOrNull(formData, 'mailingAddress'),
      usTin: strOrNull(formData, 'usTin'),
      foreignTin: strOrNull(formData, 'foreignTin'),
      foreignTinNotRequired: checked(formData, 'foreignTinNotRequired'),
      referenceNumber: practitionerRefOf(practitionerId),
      dateOfBirth: str(formData, 'dateOfBirth'),
      treatyCountry: strOrNull(formData, 'treatyCountry'),
      treatyArticle: strOrNull(formData, 'treatyArticle'),
      treatyRateBps: null,
      treatyIncomeType: null,
      signatureName: str(formData, 'signatureName'),
      signedOn: today,
    },
  });
  await finish(result, actor, PATH, 'E-33', 'tax_submitted');
}
