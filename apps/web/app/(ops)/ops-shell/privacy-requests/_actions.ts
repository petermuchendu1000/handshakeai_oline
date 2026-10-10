'use server';
/**
 * A-32 Server Actions (24 §3.2, §4.10, §5.1; C15). Post/redirect/get, so the desk works without JavaScript.
 *
 * The statutory clock is never touched here. It starts when the request is received, it is extended only by
 * `ExtendPrivacyRequest` (which records a `PRIORITY/extend` Decision Record and notifies the requester in the
 * same command), and it is stopped only by an outcome. No action on this page can quietly stop it.
 *
 * Refusing or partly fulfilling a request is **two-person**: the data owner plus a Legal second approver, whose
 * user ID the form asks for. `DecidePrivacyRequest` refuses without it (`OPS.SECOND_APPROVER_REQUIRED`), and the
 * page shows that refusal rather than hiding the control.
 */
import { redirect } from 'next/navigation';
import {
  DecidePrivacyRequest,
  ExtendPrivacyRequest,
  RecordPrivacyFulfilment,
  RequestPrivacyIdentityCheck,
  StartPrivacyRequest,
  VerifyPrivacyRequester,
} from '@pantheons/support';
import type { ActorContext, AppError, Result } from '@pantheons/kernel';
import { requireActor } from '@/server/actor';
import { errorReference, runCommand } from '@/server/composition';

const DESK = '/privacy-requests';
const METHODS = ['email_code', 'idv_reuse', 'agent_authorisation'] as const;
const EXTEND_REASONS = ['complexity', 'number_of_requests'] as const;
const REFUSE_REASONS = ['legal_obligation_to_retain', 'manifestly_unfounded', 'identity_not_verified', 'third_party_rights', 'not_our_data'] as const;

const str = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
};

const casePath = (ref: string) => `${DESK}/${encodeURIComponent(ref)}`;

function at(path: string, params: Readonly<Record<string, string>>): string {
  const query = new URLSearchParams(params).toString();
  return query ? `${path}?${query}` : path;
}

async function finish(result: Result<unknown>, actor: ActorContext, ref: string, notice: string): Promise<never> {
  if (result.ok) redirect(at(casePath(ref), { notice }));
  const error = (result as { error: AppError }).error;
  redirect(at(casePath(ref), { error: error.code, eref: await errorReference(error, actor.correlationId, 'A-32') }));
}

export async function requestIdentityCheckAction(form: FormData): Promise<void> {
  const ref = str(form, 'ref');
  const { actor } = await requireActor(casePath(ref));
  const method = str(form, 'method');
  await finish(
    await runCommand(RequestPrivacyIdentityCheck, actor, {
      privacyRequestId: str(form, 'privacyRequestId'),
      method: ((METHODS as readonly string[]).includes(method) ? method : 'email_code') as (typeof METHODS)[number],
    }),
    actor,
    ref,
    'identity_requested',
  );
}

export async function verifyRequesterAction(form: FormData): Promise<void> {
  const ref = str(form, 'ref');
  const { actor } = await requireActor(casePath(ref));
  await finish(
    await runCommand(VerifyPrivacyRequester, actor, {
      privacyRequestId: str(form, 'privacyRequestId'),
      outcome: str(form, 'outcome') === 'failed' ? 'failed' : 'verified',
    }),
    actor,
    ref,
    'identity_recorded',
  );
}

export async function startRequestAction(form: FormData): Promise<void> {
  const ref = str(form, 'ref');
  const { actor } = await requireActor(casePath(ref));
  await finish(await runCommand(StartPrivacyRequest, actor, { privacyRequestId: str(form, 'privacyRequestId') }), actor, ref, 'started');
}

export async function extendRequestAction(form: FormData): Promise<void> {
  const ref = str(form, 'ref');
  const { actor } = await requireActor(casePath(ref));
  const reason = str(form, 'reasonCode');
  await finish(
    await runCommand(ExtendPrivacyRequest, actor, {
      privacyRequestId: str(form, 'privacyRequestId'),
      reasonCode: ((EXTEND_REASONS as readonly string[]).includes(reason) ? reason : 'complexity') as (typeof EXTEND_REASONS)[number],
      reasoning: str(form, 'reasoning'),
    }),
    actor,
    ref,
    'extended',
  );
}

export async function recordFulfilmentAction(form: FormData): Promise<void> {
  const ref = str(form, 'ref');
  const { actor } = await requireActor(casePath(ref));
  const refsText = str(form, 'refs');
  // One reference per line as `module/kind/id`, which is how a repeated group posts without JavaScript.
  const refs = refsText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .slice(0, 20)
    .flatMap((line) => {
      const [module, kind, id] = line.split('/');
      return module === undefined || kind === undefined || id === undefined ? [] : [{ module, kind, id }];
    });
  await finish(
    await runCommand(RecordPrivacyFulfilment, actor, { privacyRequestId: str(form, 'privacyRequestId'), refs, responseText: str(form, 'responseText') }),
    actor,
    ref,
    'fulfilled',
  );
}

export async function decideRequestAction(form: FormData): Promise<void> {
  const ref = str(form, 'ref');
  const { actor } = await requireActor(casePath(ref));
  const reason = str(form, 'reasonCode');
  await finish(
    await runCommand(DecidePrivacyRequest, actor, {
      privacyRequestId: str(form, 'privacyRequestId'),
      outcome: str(form, 'outcome') === 'partial' ? 'partial' : 'refuse',
      reasonCode: ((REFUSE_REASONS as readonly string[]).includes(reason) ? reason : 'third_party_rights') as (typeof REFUSE_REASONS)[number],
      reasoning: str(form, 'reasoning'),
      responseText: str(form, 'responseText'),
      secondApproverUserId: str(form, 'secondApproverUserId'),
    }),
    actor,
    ref,
    'decided',
  );
}
