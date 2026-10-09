/**
 * Welfare requests and counselling referrals (25 §3.7, §3.8, §4.7; C14, C15). Every request starts SLA-WELFARE
 * (`C14.welfare_ack_hours`) in the same transaction and goes straight to the Welfare lead: it bypasses every other
 * queue, is never visible to delivery leads individually (D-54), and stores that a referral was made, never what was
 * discussed. Counselling sessions are paid by 17 as fixed units once the practitioner attests attendance (35 R-111).
 */
import { OpsWelfareRequestAcknowledged, OpsWelfareRequestOpened, OpsWelfareRequestReferred } from '@pantheons/contracts/ops';
import { defineCommand, formatTypedId, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import type { CounsellingReferralPort } from '../domain/ports';
import { manualCounsellingPort } from '../infra/counselling-manual';
import * as cases from '../infra/cases-repo';
import { startOpsClock, stopOpsClock } from '../infra/kernel';
import * as repo from '../infra/welfare-repo';
import { audit, errorsOf, idempotencyKey, isPractitioner, isStaffWith, isSystemFor, ofail, onceForKey, requireCommitmentParameter } from './support';

const uuid = z.uuid();
const origin = z.object({ module: z.string().regex(/^[a-z]+$/), ref: z.string().min(1).max(120) });

export const openWelfareInput = z.object({
  practitionerId: uuid,
  kind: z.enum(['step_away', 'counselling', 'harmful_content_report', 'talk_to_someone']),
  sourcePageId: z.enum(['E-56', 'W-08', 'E-53', 'W-01']),
  problemReportId: uuid.optional(),
  briefId: uuid.optional(),
  labOrgId: uuid.optional(),
  message: z.string().trim().min(1).max(2000).optional(),
  origin: origin.optional(),
});

export async function openWelfareRequest(ctx: CommandContext, input: z.input<typeof openWelfareInput>): Promise<Result<{ welfareRequestId: string; ref: string; isExisting: boolean; dueAt: string | null }>> {
  const parsed = openWelfareInput.parse(input);
  if (parsed.problemReportId) {
    const seen = await repo.welfareByProblemReport(ctx.tx, parsed.problemReportId);
    if (seen) return ok({ welfareRequestId: seen.id, ref: seen.ref, isExisting: true, dueAt: null });
  }
  const id = await cases.newId(ctx.tx);
  return ctx.asWriter('ops', async (w) => {
    const clock = await startOpsClock(w, { clockCode: 'SLA-WELFARE', subjectType: 'welfare_request', subjectId: id, practitionerId: parsed.practitionerId, labOrgId: parsed.labOrgId ?? null, decisionRecordId: null, actor: ctx.actor, now: ctx.now });
    if (!clock.ok) return clock;
    const ins = await repo.insertWelfare(w, { id, practitionerId: parsed.practitionerId, kind: parsed.kind, sourcePageId: parsed.sourcePageId, problemReportId: parsed.problemReportId ?? null, briefId: parsed.briefId ?? null, labOrgId: parsed.labOrgId ?? null, message: parsed.message ?? null, slaClockId: clock.value.clockId });
    if (!ins.ok) return ins;
    const ref = ins.value[0]?.ref as string;
    const e = await ctx.emit(OpsWelfareRequestOpened, { welfare_request_id: formatTypedId('wfr', id), kind: parsed.kind, ...(parsed.origin ? { origin: parsed.origin } : {}) }, { aggregateId: id, subjectPractitionerId: parsed.practitionerId });
    if (!e.ok) return e;
    await audit(ctx, 'create', 'welfare_request', id, { kind: parsed.kind, source_page: parsed.sourcePageId });
    return ok({ welfareRequestId: id, ref, isExisting: false, dueAt: clock.value.dueAt });
  });
}

export const OpenWelfareRequest = defineCommand({
  name: 'ops.OpenWelfareRequest',
  consequential: false,
  input: openWelfareInput.extend({ practitionerId: uuid.optional() }),
  output: z.object({ welfareRequestId: uuid, ref: z.string(), isExisting: z.boolean(), dueAt: z.string().nullable() }),
  errors: errorsOf('parameterNotSet', 'forbidden'),
  authorize: (actor, input) =>
    (isPractitioner(actor) && (input.practitionerId === undefined || input.practitionerId === actor.practitionerId)) ||
    isSystemFor(actor, ['ops.on_problem_report']) ||
    (isStaffWith(actor, ['support_agent', 'welfare_lead']) && input.practitionerId !== undefined),
  handler: async (ctx, input) => {
    const practitionerId = input.practitionerId ?? (ctx.actor.practitionerId as string);
    return openWelfareRequest(ctx, { ...input, practitionerId });
  },
});

export const AcknowledgeWelfareRequest = defineCommand({
  name: 'ops.AcknowledgeWelfareRequest',
  consequential: false,
  input: z.object({ welfareRequestId: uuid, note: z.string().trim().max(2000).optional() }),
  output: z.object({ welfareRequestId: uuid, clock: z.string() }),
  errors: errorsOf('conflict', 'notFound'),
  authorize: (actor) => isStaffWith(actor, ['welfare_lead']),
  handler: async (ctx, input) => {
    const r = await repo.findWelfare(ctx.tx, input.welfareRequestId);
    if (!r) return ofail('notFound');
    if (r.status !== 'open') return ofail('conflict');
    return ctx.asWriter('ops', async (w) => {
      const u = await repo.updateWelfare(w, r.id, ['open'], { status: 'acknowledged', acknowledged_by: ctx.actor.userId, acknowledged_at: ctx.now });
      if (!u.ok) return u;
      if (u.value.length === 0) return ofail('conflict');
      const s = await stopOpsClock(w, r.slaClockId, 'acknowledged', ctx.actor);
      if (!s.ok) return s;
      const e = await ctx.emit(OpsWelfareRequestAcknowledged, { welfare_request_id: formatTypedId('wfr', r.id) }, { aggregateId: r.id, subjectPractitionerId: r.practitionerId });
      if (!e.ok) return e;
      return ok({ welfareRequestId: r.id, clock: s.value });
    });
  },
});

export const RecordCounsellingReferral = defineCommand({
  name: 'ops.RecordCounsellingReferral',
  consequential: false,
  input: z.object({ welfareRequestId: uuid, providerKey: z.string().regex(/^[a-z][a-z0-9_]{1,40}$/).default('manual'), mode: z.enum(['provider_portal', 'manual']).default('manual'), idempotencyKey }),
  output: z.object({ referralId: uuid, status: z.enum(['referred', 'provider_unavailable']), sessionsOffered: z.number().int() }),
  errors: errorsOf('conflict', 'parameterNotSet', 'notFound'),
  authorize: (actor) => isStaffWith(actor, ['welfare_lead']),
  handler: async (ctx, input) => recordReferral(ctx, input, manualCounsellingPort),
});

export async function recordReferral(ctx: CommandContext, input: { welfareRequestId: string; providerKey: string; mode: 'provider_portal' | 'manual'; idempotencyKey?: string | undefined }, port: CounsellingReferralPort) {
  const r = await repo.findWelfare(ctx.tx, input.welfareRequestId);
  if (!r) return ofail('notFound');
  if (r.status !== 'acknowledged') return ofail('conflict', { status: r.status });
  const sessions = await requireCommitmentParameter<number>(ctx, 'C14.counselling_sessions_offered');
  if (!sessions.ok) return sessions;
  // The provider call carries no content; the manual adapter never calls out (25 §8, D-54).
  const outcome = await port.refer({ providerKey: input.providerKey, mode: input.mode, sessionsOffered: sessions.value.value });
  const status = outcome === 'unavailable' ? 'provider_unavailable' : 'referred';
  const existing = (await repo.referralsOf(ctx.tx, { welfareRequestId: r.id })).find((x) => x.status === 'provider_unavailable');
  return ctx.asWriter('ops', (w) =>
    onceForKey(ctx, w, input.idempotencyKey, input, async () => {
      let referralId: string;
      if (existing && status === 'referred') {
        const u = await repo.updateReferral(w, existing.id, 'provider_unavailable', { status: 'referred', mode: input.mode });
        if (!u.ok) return u;
        referralId = existing.id;
      } else {
        const ins = await repo.insertReferral(w, { welfareRequestId: r.id, practitionerId: r.practitionerId, providerKey: input.providerKey, mode: input.mode, sessionsOffered: sessions.value.value, status, referredBy: ctx.actor.userId as string });
        if (!ins.ok) return ins;
        referralId = ins.value[0]?.id as string;
      }
      if (status === 'referred') {
        const u = await repo.updateWelfare(w, r.id, ['acknowledged'], { status: 'referred' });
        if (!u.ok) return u;
        const e = await ctx.emit(OpsWelfareRequestReferred, { welfare_request_id: formatTypedId('wfr', r.id), referral_id: formatTypedId('csr', referralId), sessions_offered: sessions.value.value }, { aggregateId: r.id, subjectPractitionerId: r.practitionerId });
        if (!e.ok) return e;
      }
      await audit(ctx, 'refer', 'welfare_request', r.id, { status, mode: input.mode });
      return ok({ referralId, status, sessionsOffered: sessions.value.value });
    }),
  );
}

export const AttestCounsellingAttendance = defineCommand({
  name: 'ops.AttestCounsellingAttendance',
  consequential: false,
  input: z.object({ referralId: uuid, sessionNo: z.number().int().min(1).max(100) }),
  output: z.object({ referralId: uuid, attestedAt: z.string() }),
  errors: errorsOf('conflict', 'notFound'),
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const ref = (await repo.referralsOf(ctx.tx, { practitionerId: ctx.actor.practitionerId as string })).find((x) => x.id === input.referralId);
    if (!ref) return ofail('notFound');
    if (ref.status !== 'referred' || input.sessionNo > ref.sessionsOffered) return ofail('conflict');
    if (ref.attendanceAttestedAt !== null) return ok({ referralId: ref.id, attestedAt: ref.attendanceAttestedAt });
    return ctx.asWriter('ops', async (w) => {
      const u = await repo.updateReferral(w, ref.id, 'referred', { attendance_attested_at: ctx.now });
      if (!u.ok) return u;
      await audit(ctx, 'attest_attendance', 'counselling_referral', ref.id, { session_no: input.sessionNo });
      return ok({ referralId: ref.id, attestedAt: ctx.now });
    });
  },
});

export const RecordReferralDeclined = defineCommand({
  name: 'ops.RecordReferralDeclined',
  consequential: false,
  input: z.object({ referralId: uuid }),
  output: z.object({ referralId: uuid }),
  errors: errorsOf('conflict', 'notFound'),
  authorize: (actor) => isPractitioner(actor) || isStaffWith(actor, ['welfare_lead']),
  handler: async (ctx, input) => {
    const filter = ctx.actor.kind === 'practitioner' ? { practitionerId: ctx.actor.practitionerId as string } : {};
    const ref = (await repo.referralsOf(ctx.tx, filter)).find((x) => x.id === input.referralId);
    if (!ref) return ofail('notFound');
    if (ref.status !== 'referred') return ofail('conflict');
    return ctx.asWriter('ops', async (w) => {
      const u = await repo.updateReferral(w, ref.id, 'referred', { status: 'declined_by_practitioner' });
      if (!u.ok) return u;
      await audit(ctx, 'decline', 'counselling_referral', ref.id);
      return ok({ referralId: ref.id });
    });
  },
});

export const CloseWelfareRequest = defineCommand({
  name: 'ops.CloseWelfareRequest',
  consequential: false,
  input: z.object({ welfareRequestId: uuid, closeReason: z.enum(['resolved', 'practitioner_declined', 'no_response', 'referred_elsewhere']).default('resolved') }),
  output: z.object({ welfareRequestId: uuid }),
  errors: errorsOf('conflict', 'notFound', 'forbidden'),
  authorize: (actor) => isStaffWith(actor, ['welfare_lead']) || isPractitioner(actor),
  handler: async (ctx, input) => {
    const r = await repo.findWelfare(ctx.tx, input.welfareRequestId);
    if (!r) return ofail('notFound');
    if (r.status === 'closed') return ofail('conflict');
    const byPractitioner = ctx.actor.kind === 'practitioner';
    if (byPractitioner && (r.practitionerId !== ctx.actor.practitionerId || r.status !== 'open')) return ofail('forbidden');
    if (!byPractitioner && r.status === 'open') return ofail('conflict', { reason: 'acknowledge first' });
    return ctx.asWriter('ops', async (w) => {
      const u = await repo.updateWelfare(w, r.id, byPractitioner ? ['open'] : ['acknowledged', 'referred'], { status: 'closed', closed_at: ctx.now, close_reason: byPractitioner ? 'practitioner_declined' : input.closeReason });
      if (!u.ok) return u;
      if (u.value.length === 0) return ofail('conflict');
      if (byPractitioner) {
        const s = await stopOpsClock(w, r.slaClockId, 'withdrawn_by_requester', ctx.actor);
        if (!s.ok) return s;
      }
      await audit(ctx, 'close', 'welfare_request', r.id, { by: ctx.actor.kind });
      return ok({ welfareRequestId: r.id });
    });
  },
});
