'use server';
/**
 * Server Actions for module 11's practitioner pages (00 §10: one action per command, each re-resolves the actor and
 * redirects with `?notice=` or `?error=CODE&ref=`, so every form works without JavaScript). File uploads go through
 * the route handlers beside the pages (`onboarding/profile/upload`, `onboarding/credentials/add`,
 * `onboarding/credentials/document`), because a Server Action body is capped at 1 MB by default.
 */
import { redirect } from 'next/navigation';
import { GetProfile, GetTaxonomy, GetVerificationStatus } from '@pantheons/contracts/profile';
import {
  ClaimHandle,
  ConfirmParsedProfile,
  DeclareWorkAuthorisation,
  DeclineBackgroundCheck,
  DeleteCv,
  ENGAGEMENT_TYPES,
  HOURS_BANDS,
  PAUSE_REASONS,
  PauseLookingForWork,
  REQUIRED_DECLARATIONS,
  RequestLegalNameChange,
  RequestManualIdentityReview,
  ResolveCredentialAttention,
  ResumeLookingForWork,
  RetryCvParse,
  SetAvailability,
  SetFields,
  SetPrivateMinimumRate,
  StartBackgroundCheck,
  SuggestTaxonomyEntry,
  UpdateProfile,
  WEEKDAYS,
  WINDOW_PARTS,
  WithdrawCredential,
  maskFromWindows,
  protectNumber,
  startIdentityCheck,
} from '@pantheons/profile';
import { fail } from '@pantheons/kernel';
import { requireActor } from '@/server/actor';
import { runCommand, runQuery } from '@/server/composition';
import { profileRuntime } from '@/server/profile-runtime';
import { copyHash, t } from './messages';
import { inputToMinor } from './reference';
import { bool, errorParams, finish, intOrNull, str, strOrNull, withQuery } from './server';

const E02 = '/onboarding/profile';
const E03 = '/onboarding/credentials';
const E04 = '/onboarding/availability';
const E06 = '/verify/identity';
const E08 = '/verify/work-authorisation';
const E10 = '/verify/background';
const E47 = '/settings/profile';

const invalid = () => fail({ code: 'PROFILE.INPUT_INVALID', category: 'validation' });

/** Indexed rows `prefix.<i>.<name>` up to `prefix.count`. */
function rows(form: FormData, prefix: string): ((name: string) => string)[] {
  const count = Math.min(intOrNull(form, `${prefix}.count`) ?? 0, 60);
  return Array.from({ length: count }, (_, i) => (name: string) => str(form, `${prefix}.${i}.${name}`));
}

// ---------------------------------------------------------------- E-02 Profile builder: CV import

export async function confirmProfileAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(E02);
  const current = await runQuery(GetProfile, actor, {});
  const kept = new Map((current.ok ? current.value.fields : []).map((f) => [f.fieldId, f]));
  const experience = rows(form, 'exp')
    .map((r) => ({ id: r('id') || null, remove: r('remove') === 'on', role: r('role'), organisation: r('organisation'), startOn: r('startOn'), endOn: r('isCurrent') === 'on' ? null : r('endOn') || null, isCurrent: r('isCurrent') === 'on', description: r('description') || null }))
    .filter((e) => e.id !== null || e.role.length > 0);
  const education = rows(form, 'edu')
    .map((r) => ({ id: r('id') || null, remove: r('remove') === 'on', degree: r('degree'), institution: r('institution'), fieldId: null, completedYear: /^\d{4}$/.test(r('year')) ? Number(r('year')) : null }))
    .filter((e) => e.id !== null || e.degree.length > 0);
  const languages = rows(form, 'lang')
    .map((r) => ({ code: r('code'), level: r('level') as 'native' | 'fluent' | 'professional' | 'basic' }))
    .filter((l) => l.code.length > 0);
  const main = str(form, 'field.main');
  const others = form.getAll('field.other').filter((v): v is string => typeof v === 'string' && v.length > 0 && v !== main);
  const fields = [main, ...others]
    .filter((id) => id.length > 0)
    .map((fieldId, i) => {
      const k = kept.get(fieldId);
      return { fieldId, isPrimary: i === 0, yearsInPractice: k?.yearsSource === 'declared' ? k.yearsInPractice : null, yearsSource: k?.yearsSource ?? ('computed' as const), isCurrentPractice: true, practiceSettingCode: k?.practiceSettingCode ?? null };
    });
  const result = await runCommand(ConfirmParsedProfile, actor, { headline: { role: str(form, 'headline.role'), organisation: strOrNull(form, 'headline.organisation') }, experience, education, languages, fields, stillAccurate: false });
  await finish(result, actor, E02, 'E-02', 'saved', E03);
}

export async function reconfirmProfileAction(): Promise<void> {
  const { actor } = await requireActor(E02);
  const current = await runQuery(GetProfile, actor, {});
  if (!current.ok) await finish(current, actor, E02, 'E-02');
  const p = current.ok ? current.value : null;
  const head = p?.experience.find((e) => e.isCurrent);
  const result = await runCommand(ConfirmParsedProfile, actor, {
    headline: { role: head?.role ?? '', organisation: head?.organisation ?? null },
    fields: (p?.fields ?? []).map((f) => ({ fieldId: f.fieldId, isPrimary: f.isPrimary, yearsInPractice: f.yearsSource === 'declared' ? f.yearsInPractice : null, yearsSource: f.yearsSource, isCurrentPractice: f.isCurrentPractice, practiceSettingCode: f.practiceSettingCode })),
    stillAccurate: true,
  });
  await finish(result, actor, E02, 'E-02', 'reconfirmed');
}

export async function retryCvParseAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(E02);
  await finish(await runCommand(RetryCvParse, actor, { cvDocumentId: str(form, 'cvDocumentId') }), actor, E02, 'E-02', 'retrying');
}

export async function deleteCvAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(E47);
  const back = str(form, 'back') === E02 ? E02 : E47;
  await finish(await runCommand(DeleteCv, actor, { cvDocumentId: str(form, 'cvDocumentId') }), actor, back, back === E02 ? 'E-02' : 'E-47', 'cv_deleted');
}

export async function suggestFieldAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(E02);
  const back = str(form, 'back') === E03 ? E03 : E02;
  await finish(await runCommand(SuggestTaxonomyEntry, actor, { kind: 'field', text: str(form, 'text') }), actor, back, back === E03 ? 'E-03' : 'E-02', 'suggested');
}

// ---------------------------------------------------------------- E-03 Fields and credentials

export async function withdrawCredentialAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(E03);
  await finish(await runCommand(WithdrawCredential, actor, { credentialId: str(form, 'credentialId') }), actor, E03, 'E-03', 'withdrawn');
}

export async function confirmCredentialNameAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(E03);
  await finish(await runCommand(ResolveCredentialAttention, actor, { credentialId: str(form, 'credentialId'), resolution: 'confirm_name', explanation: str(form, 'explanation') }), actor, E03, 'E-03', 'resolved');
}

export async function correctCredentialNumberAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(E03);
  const credentialId = str(form, 'credentialId');
  const [status, taxonomy] = await Promise.all([runQuery(GetVerificationStatus, actor, {}), runQuery(GetTaxonomy, actor, {})]);
  const credential = status.ok ? status.value.credentials.find((c) => c.credentialId === credentialId) : undefined;
  const type = credential && taxonomy.ok ? taxonomy.value.credentialTypes.find((x) => x.id === credential.credentialTypeId) : undefined;
  if (!credential || !type) await finish(invalid(), actor, E03, 'E-03');
  const number = await protectNumber(profileRuntime(), type?.code ?? '', credential?.jurisdictionCode ?? null, str(form, 'number'));
  if (number === null) await finish(fail({ code: 'PROFILE.DEPENDENCY_UNAVAILABLE', category: 'dependency' }), actor, E03, 'E-03');
  await finish(await runCommand(ResolveCredentialAttention, actor, { credentialId, resolution: 'corrected_number', number: number as NonNullable<typeof number> }), actor, E03, 'E-03', 'resolved');
}

export async function saveFieldsAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(E03);
  const main = str(form, 'main');
  const fields = rows(form, 'fld')
    .map((r) => {
      const years = /^\d{1,2}$/.test(r('years')) ? Number(r('years')) : null;
      return { fieldId: r('fieldId'), isPrimary: r('fieldId') === main, yearsInPractice: years, yearsSource: years === null ? ('computed' as const) : ('declared' as const), isCurrentPractice: r('current') !== 'off', practiceSettingCode: r('setting') || null };
    })
    .filter((f) => f.fieldId.length > 0 && str(form, `keep.${f.fieldId}`) !== 'off');
  await finish(await runCommand(SetFields, actor, { fields }), actor, E03, 'E-03');
}

// ---------------------------------------------------------------- E-04 Availability and preferences (E-47 reuses)

export async function saveAvailabilityAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(E04);
  const back = str(form, 'back') === E47 ? E47 : E04;
  const band = str(form, 'hoursBand');
  const windows = WEEKDAYS.flatMap((d, day) => WINDOW_PARTS.flatMap((p, part) => (bool(form, `w.${d}.${p}`) ? [{ day, part }] : [])));
  const types = form.getAll('types').filter((v): v is (typeof ENGAGEMENT_TYPES)[number] => typeof v === 'string' && (ENGAGEMENT_TYPES as readonly string[]).includes(v));
  const result = await runCommand(SetAvailability, actor, {
    hoursBand: (HOURS_BANDS as readonly string[]).includes(band) ? (band as (typeof HOURS_BANDS)[number]) : null,
    timeZone: str(form, 'timeZone') || actor.timeZone,
    startOn: strOrNull(form, 'startOn'),
    workingWindowsMask: windows.length > 0 ? maskFromWindows(windows) : null,
    preferredEngagementTypes: types,
  });
  await finish(result, actor, back, back === E47 ? 'E-47' : 'E-04', 'saved', str(form, 'finish') === '1' && result.ok ? '/home' : undefined);
}

export async function saveMinimumRateAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(E04);
  const back = str(form, 'back') === E47 ? E47 : E04;
  const currency = str(form, 'currency');
  const amount = str(form, 'amount');
  const input = currency.length === 0 && amount.length === 0 ? { amountMinor: null, currency: null } : { amountMinor: inputToMinor(amount, currency || 'USD'), currency: currency || null };
  if (input.currency !== null && input.amountMinor === null) await finish(fail({ code: 'PROFILE.CURRENCY_INVALID', category: 'validation' }), actor, back, 'E-04');
  await finish(await runCommand(SetPrivateMinimumRate, actor, input), actor, back, back === E47 ? 'E-47' : 'E-04', 'rate_saved');
}

// ---------------------------------------------------------------- E-06 Identity verification

export async function startIdentityAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(E06);
  const handoff = str(form, 'handoff') === 'qr_shown' ? 'qr_shown' : 'none';
  const started = await startIdentityCheck(profileRuntime(), actor, { handoff });
  if (!started.ok) redirect(withQuery(E06, await errorParams(started.error, actor, 'E-06')));
  // Desktop → the vendor's hosted flow; "Use my phone instead" → E-06 shows the link to open on the phone.
  if (handoff === 'qr_shown') redirect(withQuery(E06, { notice: 'phone' }));
  redirect(started.value.hostedUrl);
}

export async function requestIdentityReviewAction(): Promise<void> {
  const { actor } = await requireActor(E06);
  await finish(await runCommand(RequestManualIdentityReview, actor, { reason: 'accessibility' }), actor, E06, 'E-06', 'review_requested');
}

// ---------------------------------------------------------------- E-08 Work authorisation and tax residence

export async function declareWorkAuthorisationAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(E08);
  const residence = str(form, 'residenceCountry');
  const declarations = await Promise.all(REQUIRED_DECLARATIONS.map(async (key) => ({ key, accepted: bool(form, `decl.${key}`), copy_version_sha256: await copyHash(t(`E-08.declarations.${key}`)) })));
  const result = await runCommand(DeclareWorkAuthorisation, actor, {
    residenceCountry: residence,
    residenceRegion: strOrNull(form, 'residenceRegion'),
    residenceCity: strOrNull(form, 'residenceCity'),
    postalCode: strOrNull(form, 'postalCode'),
    taxResidenceCountry: bool(form, 'taxSame') || str(form, 'taxResidenceCountry').length === 0 ? residence : str(form, 'taxResidenceCountry'),
    declarations,
    legalName: strOrNull(form, 'legalName'),
  });
  await finish(result, actor, E08, 'E-08', 'declared');
}

export async function requestLegalNameChangeAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(E08);
  const back = str(form, 'back') === E47 ? E47 : E08;
  await finish(await runCommand(RequestLegalNameChange, actor, { newLegalName: str(form, 'newLegalName'), reason: str(form, 'reason') }), actor, back, back === E47 ? 'E-47' : 'E-08', 'name_change');
}

// ---------------------------------------------------------------- E-10 Background check

export async function consentBackgroundCheckAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(E10);
  if (!bool(form, 'consented')) await finish(fail({ code: 'PROFILE.CONSENT_REQUIRED', category: 'validation' }), actor, E10, 'E-10');
  const copy = (['disclosure', 'local_notices', 'authorisation'] as const).map((s) => t(`E-10.consent.${s}.body`)).join('\n');
  const result = await runCommand(StartBackgroundCheck, actor, { backgroundCheckId: str(form, 'backgroundCheckId'), consentSectionsOpened: ['disclosure', 'local_notices', 'authorisation'], consentCopySha256: await copyHash(copy), consented: true });
  await finish(result, actor, E10, 'E-10', 'consented');
}

export async function declineBackgroundCheckAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(E10);
  await finish(await runCommand(DeclineBackgroundCheck, actor, { backgroundCheckId: str(form, 'backgroundCheckId') }), actor, E10, 'E-10', 'declined');
}

// ---------------------------------------------------------------- E-47 Settings: profile

export async function updateIdentityAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(E47);
  const result = await runCommand(UpdateProfile, actor, { section: 'identity', preferredName: strOrNull(form, 'preferredName'), pronouns: strOrNull(form, 'pronouns'), professionalName: strOrNull(form, 'professionalName') });
  await finish(result, actor, E47, 'E-47');
}

export async function saveLinksAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(E47);
  const links = rows(form, 'link')
    .map((r) => ({ id: r('id') || null, remove: r('remove') === 'on', kind: r('kind') as 'linkedin' | 'orcid' | 'registry_listing' | 'portfolio' | 'other', url: r('url'), visibility: r('visibility') as 'private' | 'referees_and_staff' | 'record' }))
    .filter((l) => l.id !== null || l.url.length > 0);
  if (links.length === 0) redirect(E47);
  await finish(await runCommand(UpdateProfile, actor, { section: 'links', links }), actor, E47, 'E-47');
}

export async function pauseLookingAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(E47);
  const until = str(form, 'until');
  const reason = str(form, 'reason');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(until) || !(PAUSE_REASONS as readonly string[]).includes(reason)) await finish(invalid(), actor, E47, 'E-47');
  await finish(await runCommand(PauseLookingForWork, actor, { until: `${until}T23:59:59Z`, reason: reason as (typeof PAUSE_REASONS)[number] }), actor, E47, 'E-47', 'paused');
}

export async function resumeLookingAction(): Promise<void> {
  const { actor } = await requireActor(E47);
  await finish(await runCommand(ResumeLookingForWork, actor, {}), actor, E47, 'E-47', 'resumed');
}

export async function claimHandleAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(E47);
  const lock = intOrNull(form, 'lockVersion');
  await finish(await runCommand(ClaimHandle, actor, { handle: str(form, 'handle'), ...(lock === null ? {} : { expectedLockVersion: lock }) }), actor, E47, 'E-47', 'handle');
}
