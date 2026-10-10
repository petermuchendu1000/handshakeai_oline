'use server';
/**
 * E-56 Server Actions (Protected Assignments, 25 §4.9; C14). Stepping away is always allowed from any device and
 * carries no penalty to Standing, level, the review record or offers. "Talk to someone" and "Book counselling" open
 * a welfare request on the bypass queue. Updating settings and attesting counselling attendance are the
 * practitioner's own, non-consequential changes. Opt-in itself is captured in the Protected Assignments consent
 * flow (it needs the content/23 consent-document version, which this page does not hold).
 */
import { redirect } from 'next/navigation';
import { AttestCounsellingAttendance, OpenWelfareRequest, StepAwayFromProtected, UpdateProtectedSettings } from '@pantheons/ops';
import type { ActorContext, AppError, Result } from '@pantheons/kernel';
import { requireActor } from '@/server/actor';
import { errorReference, runCommand } from '@/server/composition';

const PATH = '/settings/protected';

function q(params: Readonly<Record<string, string>>): string {
  const s = new URLSearchParams(params).toString();
  return s ? `${PATH}?${s}` : PATH;
}

async function done(result: Result<unknown>, actor: ActorContext, notice: string): Promise<never> {
  if (result.ok) redirect(q({ notice }));
  const error = result.error as AppError;
  redirect(q({ error: error.code, ref: await errorReference(error, actor.correlationId, 'E-56') }));
}

const str = (form: FormData, name: string): string => {
  const v = form.get(name);
  return typeof v === 'string' ? v.trim() : '';
};
const hoursToSeconds = (form: FormData, name: string): number | null => {
  const raw = str(form, name);
  if (raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 3600) : null;
};

export async function updateProtectedSettingsAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  const categories = form.getAll('categories').filter((v): v is string => typeof v === 'string');
  await done(
    await runCommand(UpdateProtectedSettings, actor, {
      ...(categories.length > 0 ? { categories } : {}),
      personalDailyCapSeconds: hoursToSeconds(form, 'personalDailyCapHours'),
      personalWeeklyCapSeconds: hoursToSeconds(form, 'personalWeeklyCapHours'),
      warnBeforeEach: str(form, 'warnBeforeEach') === 'on',
    }),
    actor,
    'saved',
  );
}

export async function stepAwayAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  const message = str(form, 'message');
  await done(
    await runCommand(StepAwayFromProtected, actor, {
      sourcePageId: 'E-56',
      talkToSomeone: str(form, 'talkToSomeone') === 'true',
      ...(message ? { message } : {}),
    }),
    actor,
    'stepped_away',
  );
}

export async function openWelfareRequestAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  const kind = str(form, 'kind') === 'counselling' ? 'counselling' : 'talk_to_someone';
  const message = str(form, 'message');
  await done(
    await runCommand(OpenWelfareRequest, actor, {
      practitionerId: actor.practitionerId as string,
      kind,
      sourcePageId: 'E-56',
      ...(message ? { message } : {}),
    }),
    actor,
    'welfare_opened',
  );
}

export async function attestCounsellingAction(form: FormData): Promise<void> {
  const { actor } = await requireActor(PATH);
  const sessionNo = Number(str(form, 'sessionNo'));
  await done(
    await runCommand(AttestCounsellingAttendance, actor, {
      referralId: str(form, 'referralId'),
      sessionNo: Number.isFinite(sessionNo) && sessionNo >= 1 ? sessionNo : 1,
    }),
    actor,
    'attested',
  );
}
