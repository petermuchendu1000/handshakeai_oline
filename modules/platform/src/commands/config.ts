/**
 * Configuration parameters, feature flags, critical schedules and the two-person change mechanism
 * (26 §5.1 "Flags, configuration and change proposals", §3.12, §3.13, §4.8).
 *
 * The shape of §4.8 in code: `SetConfigParameter` applies a one-person change directly, and turns a
 * two-person change into a `ProposeChange`; `ApproveChange` applies it in one transaction with the Decision
 * Record and the audit row. A C-prefixed key is always refused — commitment parameters change only in 25 with
 * A-27 sign-off (`PLATFORM.COMMITMENT_PARAMETER_IN_25`).
 */
import { defineCommand, isCommitmentParameterKey, isSystem, ok, type CommandContext, type Instant, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import { PlatformConfigParameterChanged, PlatformFeatureFlagChanged } from '@pantheons/contracts/platform';
import { flagRulesV1Schema } from '../domain/flags';
import {
  appendFlagVersion,
  appendParameterVersion,
  closeProposal,
  expireProposals,
  flagByKey,
  insertProposal,
  parameterByKey,
  pendingProposalFor,
  proposalById,
  scheduleByName,
  setScheduleEnabled,
  type TargetKind,
} from '../infra/config';
import { numberParameter } from '../infra/parameters';
import { ROLES, errorsOf, idempotencyKey, isStaffWith, onceForKey, pfail, reasonText } from './_shared';

const PROPOSAL_TTL_HOURS_KEY = 'platform.change_proposal_ttl_hours';

function addHours(now: Instant, hours: number): Instant {
  return new Date(Date.parse(now) + hours * 3_600_000).toISOString() as Instant;
}

async function proposalExpiry(ctx: CommandContext): Promise<Result<Instant>> {
  const hours = await numberParameter({ getParameter: ctx.getParameter }, PROPOSAL_TTL_HOURS_KEY, ctx.now);
  if (!hours.ok) return hours;
  return ok(addHours(ctx.now, hours.value));
}

/** The value a parameter's `value_type` admits (26 §4.8 item 1). */
function valueMatchesType(value: unknown, valueType: string): boolean {
  switch (valueType) {
    case 'int':
      return typeof value === 'number' && Number.isInteger(value);
    case 'decimal':
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'bool':
      return typeof value === 'boolean';
    case 'text':
      return typeof value === 'string';
    case 'seconds':
    case 'minutes':
    case 'hours':
    case 'days':
    case 'bps':
      return typeof value === 'number' && Number.isInteger(value) && value >= 0;
    case 'json':
      return value !== undefined;
    default:
      return value !== undefined;
  }
}

/**
 * A two-person change is two PEOPLE (26 §4.8). `SetConfigParameter`, `SetFeatureFlag` and `SetScheduleEnabled`
 * all admit a system actor, because the one-person path is how a job corrects an operational limit — but a
 * system actor has no `userId`, and `platform.change_proposals.proposed_by_user_id` is NOT NULL precisely so a
 * proposal always names the person who made it. Without this guard the insert died with sqlstate 23502 and the
 * caller saw PLATFORM.INTERNAL, which says nothing; found by `kernel.int.test.ts` on a clean database.
 */
const proposerOf = (ctx: { actor: { userId: string | null } }): string | null => ctx.actor.userId;

export const SetConfigParameter = defineCommand({
  name: 'platform.SetConfigParameter',
  input: z.object({
    key: z.string().min(3).max(120),
    value: z.unknown(),
    effectiveFrom: z.iso.datetime({ offset: true }).optional(),
    reason: reasonText,
    idempotencyKey,
  }),
  output: z.object({
    key: z.string(),
    outcome: z.enum(['applied', 'proposed']),
    versionNo: z.number().int().nullable(),
    proposalId: z.uuid().nullable(),
  }),
  consequential: false,
  errors: errorsOf('commitmentParameterIn25', 'valueInvalid', 'notFound', 'twoPersonRequired', 'conflict'),
  authorize: (actor) => isStaffWith(actor, ROLES.configure) || isSystem(actor),
  handler: async (ctx, input) => {
    if (isCommitmentParameterKey(input.key)) return pfail('commitmentParameterIn25', { key: input.key });
    const parameter = await parameterByKey(ctx.tx, input.key);
    if (parameter === null) return pfail('notFound', { key: input.key });
    if (!valueMatchesType(input.value, parameter.valueType)) return pfail('valueInvalid', { key: input.key, valueType: parameter.valueType });
    const effectiveFrom = (input.effectiveFrom ?? ctx.now) as Instant;

    if (parameter.requiresTwoPerson) {
      const proposer = proposerOf(ctx);
      if (proposer === null) return pfail('twoPersonRequired', { reason: 'a_proposal_must_name_the_person_who_made_it' });
      const pending = await pendingProposalFor(ctx.tx, 'config_parameter', input.key);
      if (pending !== null) return pfail('conflict', { proposalId: pending.proposalId });
      const expiry = await proposalExpiry(ctx);
      if (!expiry.ok) return expiry;
      return ctx.asWriter('platform', (w) =>
        onceForKey(ctx, w, input.idempotencyKey, input, async () => {
          const proposed = await insertProposal(w, {
            targetKind: 'config_parameter',
            targetKey: input.key,
            proposedChange: { value: input.value, effectiveFrom },
            baseVersionNo: parameter.currentVersionNo,
            reason: input.reason,
            proposedByUserId: proposer,
            expiresAt: expiry.value,
          });
          if (!proposed.ok) return proposed;
          await ctx.recordAudit({
            action: 'config_change',
            objectType: 'config_parameter',
            objectId: parameter.parameterId,
            details: { key: input.key, phase: 'proposed', proposal_id: proposed.value.proposalId, reason: input.reason },
          });
          return ok({ key: input.key, outcome: 'proposed' as const, versionNo: null, proposalId: proposed.value.proposalId });
        }),
      );
    }

    return ctx.asWriter('platform', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const appended = await appendParameterVersion(w, {
          parameterId: parameter.parameterId,
          value: input.value,
          effectiveFrom,
          reason: input.reason,
          setByUserId: ctx.actor.userId,
          secondApproverUserId: null,
          decisionRecordId: null,
          baseVersionNo: parameter.currentVersionNo,
        });
        if (!appended.ok) return appended;
        await ctx.recordAudit({
          action: 'config_change',
          objectType: 'config_parameter',
          objectId: parameter.parameterId,
          details: { key: input.key, phase: 'applied', version_no: appended.value.versionNo, reason: input.reason },
        });
        // `platform.config_parameter.changed` requires `decision_record_id` in the generated contract
        // (packages/contracts/src/platform/events.ts), but a one-person change to a non-consequential parameter
        // records no Decision Record (26 §4.8 item 2). Emitting here would mean inventing a DR id, so the event
        // is withheld on this path and `platform.config_cache_seconds` (30 s) bounds the staleness it would have
        // shortened. Reported to the contracts owner: the field needs `.nullable()`.
        return ok({ key: input.key, outcome: 'applied' as const, versionNo: appended.value.versionNo, proposalId: null });
      }),
    );
  },
});

/**
 * SetFeatureFlag (26 §5.1, §4.8 item 4). Turning a protective kill switch **off** is a two-person change;
 * turning one on is one person, because failing safe must never need a second signature.
 */
export const SetFeatureFlag = defineCommand({
  name: 'platform.SetFeatureFlag',
  input: z.object({
    key: z.string().min(3).max(120),
    rules: z.unknown(),
    reason: reasonText,
    idempotencyKey,
  }),
  output: z.object({
    key: z.string(),
    outcome: z.enum(['applied', 'proposed']),
    versionNo: z.number().int().nullable(),
    proposalId: z.uuid().nullable(),
  }),
  consequential: false,
  errors: errorsOf('flagRulesInvalid', 'notFound', 'twoPersonRequired', 'conflict'),
  authorize: (actor) => isStaffWith(actor, ROLES.configure) || isSystem(actor),
  handler: async (ctx, input) => {
    const parsed = flagRulesV1Schema.safeParse(input.rules);
    if (!parsed.success) return pfail('flagRulesInvalid', { key: input.key });
    const flag = await flagByKey(ctx.tx, input.key);
    if (flag === null) return pfail('notFound', { key: input.key });

    // A kill switch whose new rules disable it is weakening a protective behaviour: two people (§4.8 item 4).
    const nextEnabled = parsed.data.default === true || parsed.data.default === 'on';
    const weakeningKillSwitch = flag.kind === 'kill_switch' && !nextEnabled;
    if (weakeningKillSwitch) {
      const proposer = proposerOf(ctx);
      if (proposer === null) return pfail('twoPersonRequired', { reason: 'a_proposal_must_name_the_person_who_made_it' });
      const pending = await pendingProposalFor(ctx.tx, 'feature_flag', input.key);
      if (pending !== null) return pfail('conflict', { proposalId: pending.proposalId });
      const expiry = await proposalExpiry(ctx);
      if (!expiry.ok) return expiry;
      return ctx.asWriter('platform', (w) =>
        onceForKey(ctx, w, input.idempotencyKey, input, async () => {
          const proposed = await insertProposal(w, {
            targetKind: 'feature_flag',
            targetKey: input.key,
            proposedChange: { rules: parsed.data },
            baseVersionNo: flag.currentVersionNo,
            reason: input.reason,
            proposedByUserId: proposer,
            expiresAt: expiry.value,
          });
          if (!proposed.ok) return proposed;
          await ctx.recordAudit({
            action: 'flag_change',
            objectType: 'feature_flag',
            objectId: flag.flagId,
            details: { key: input.key, phase: 'proposed', proposal_id: proposed.value.proposalId, reason: input.reason },
          });
          return ok({ key: input.key, outcome: 'proposed' as const, versionNo: null, proposalId: proposed.value.proposalId });
        }),
      );
    }

    return ctx.asWriter('platform', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const appended = await appendFlagVersion(w, {
          flagId: flag.flagId,
          rules: parsed.data,
          reason: input.reason,
          setByUserId: ctx.actor.userId,
          baseVersionNo: flag.currentVersionNo,
        });
        if (!appended.ok) return appended;
        await ctx.recordAudit({
          action: 'flag_change',
          objectType: 'feature_flag',
          objectId: flag.flagId,
          details: { key: input.key, phase: 'applied', version_no: appended.value.versionNo, reason: input.reason },
        });
        const emitted = await ctx.emit(
          PlatformFeatureFlagChanged,
          { key: input.key, version_no: appended.value.versionNo, kind: flag.kind },
          { aggregateId: flag.flagId },
        );
        if (!emitted.ok) return emitted;
        return ok({ key: input.key, outcome: 'applied' as const, versionNo: appended.value.versionNo, proposalId: null });
      }),
    );
  },
});

export const ArchiveFeatureFlag = defineCommand({
  name: 'platform.ArchiveFeatureFlag',
  input: z.object({ key: z.string().min(3).max(120), reason: reasonText }),
  output: z.object({ key: z.string() }),
  consequential: false,
  errors: errorsOf('notFound'),
  authorize: (actor) => isStaffWith(actor, ROLES.configure),
  handler: async (ctx, input) => {
    const flag = await flagByKey(ctx.tx, input.key);
    if (flag === null) return pfail('notFound', { key: input.key });
    return ctx.asWriter('platform', async (w) => {
      const { archiveFlag } = await import('../infra/config');
      const archived = await archiveFlag(w, input.key);
      if (!archived.ok) return archived;
      await ctx.recordAudit({ action: 'flag_change', objectType: 'feature_flag', objectId: flag.flagId, details: { key: input.key, phase: 'archived', reason: input.reason } });
      return ok({ key: input.key });
    });
  },
});

/**
 * SetScheduleEnabled (26 §5.1, §3.13). A commitment-critical schedule may only be disabled through an approved
 * change proposal: a disabled critical schedule withholds the composite heartbeat H3 and pages the founder, so
 * nobody turns one off alone.
 */
export const SetScheduleEnabled = defineCommand({
  name: 'platform.SetScheduleEnabled',
  input: z.object({
    jobName: z.string().regex(/^[a-z_]+\.[a-z0-9_]+$/),
    isEnabled: z.boolean(),
    reason: reasonText,
    idempotencyKey,
  }),
  output: z.object({ jobName: z.string(), outcome: z.enum(['applied', 'proposed']), proposalId: z.uuid().nullable() }),
  consequential: false,
  errors: errorsOf('jobUnknown', 'twoPersonRequired', 'conflict'),
  authorize: (actor) => isStaffWith(actor, ROLES.configure),
  handler: async (ctx, input) => {
    const schedule = await scheduleByName(ctx.tx, input.jobName);
    if (schedule === null) return pfail('jobUnknown', { jobName: input.jobName });

    // Disabling a critical schedule needs two people; enabling one is a single, safe action.
    if (schedule.isCommitmentCritical && !input.isEnabled) {
      const proposer = proposerOf(ctx);
      if (proposer === null) return pfail('twoPersonRequired', { reason: 'a_proposal_must_name_the_person_who_made_it' });
      const pending = await pendingProposalFor(ctx.tx, 'schedule', input.jobName);
      if (pending !== null) return pfail('conflict', { proposalId: pending.proposalId });
      const expiry = await proposalExpiry(ctx);
      if (!expiry.ok) return expiry;
      return ctx.asWriter('platform', (w) =>
        onceForKey(ctx, w, input.idempotencyKey, input, async () => {
          const proposed = await insertProposal(w, {
            targetKind: 'schedule',
            targetKey: input.jobName,
            proposedChange: { isEnabled: input.isEnabled },
            baseVersionNo: schedule.lockVersion,
            reason: input.reason,
            proposedByUserId: proposer,
            expiresAt: expiry.value,
          });
          if (!proposed.ok) return proposed;
          await ctx.recordAudit({
            action: 'config_change',
            objectType: 'schedule',
            objectId: null,
            objectRef: input.jobName,
            details: { job_name: input.jobName, phase: 'proposed', is_enabled: input.isEnabled, proposal_id: proposed.value.proposalId, reason: input.reason },
          });
          return ok({ jobName: input.jobName, outcome: 'proposed' as const, proposalId: proposed.value.proposalId });
        }),
      );
    }

    return ctx.asWriter('platform', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const set = await setScheduleEnabled(w, { jobName: input.jobName, isEnabled: input.isEnabled, lockVersion: schedule.lockVersion });
        if (!set.ok) return set;
        await ctx.recordAudit({
          action: 'config_change',
          objectType: 'schedule',
          objectId: null,
          objectRef: input.jobName,
          details: { job_name: input.jobName, phase: 'applied', is_enabled: input.isEnabled, reason: input.reason },
        });
        return ok({ jobName: input.jobName, outcome: 'applied' as const, proposalId: null });
      }),
    );
  },
});

export const ProposeChange = defineCommand({
  name: 'platform.ProposeChange',
  input: z.object({
    targetKind: z.enum(['config_parameter', 'feature_flag', 'schedule']),
    targetKey: z.string().min(3).max(120),
    proposedChange: z.record(z.string(), z.unknown()),
    reason: reasonText,
    idempotencyKey,
  }),
  output: z.object({ proposalId: z.uuid() }),
  consequential: false,
  errors: errorsOf('notFound', 'conflict', 'commitmentParameterIn25', 'twoPersonRequired'),
  authorize: (actor) => isStaffWith(actor, ROLES.configure),
  handler: async (ctx, input) => {
    if (input.targetKind === 'config_parameter' && isCommitmentParameterKey(input.targetKey)) {
      return pfail('commitmentParameterIn25', { key: input.targetKey });
    }
    const proposer = proposerOf(ctx);
    if (proposer === null) return pfail('twoPersonRequired', { reason: 'a_proposal_must_name_the_person_who_made_it' });
    const base = await baseVersionOf(ctx, input.targetKind, input.targetKey);
    if (base === null) return pfail('notFound', { targetKind: input.targetKind, targetKey: input.targetKey });
    const pending = await pendingProposalFor(ctx.tx, input.targetKind, input.targetKey);
    if (pending !== null) return pfail('conflict', { proposalId: pending.proposalId });
    const expiry = await proposalExpiry(ctx);
    if (!expiry.ok) return expiry;
    return ctx.asWriter('platform', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const proposed = await insertProposal(w, {
          targetKind: input.targetKind,
          targetKey: input.targetKey,
          proposedChange: input.proposedChange,
          baseVersionNo: base.versionNo,
          reason: input.reason,
          proposedByUserId: proposer,
          expiresAt: expiry.value,
        });
        if (!proposed.ok) return proposed;
        await ctx.recordAudit({
          action: 'config_change',
          objectType: input.targetKind,
          objectId: base.objectId,
          objectRef: input.targetKey,
          details: { phase: 'proposed', target_key: input.targetKey, proposal_id: proposed.value.proposalId, reason: input.reason },
        });
        return ok({ proposalId: proposed.value.proposalId });
      }),
    );
  },
});

async function baseVersionOf(ctx: CommandContext, kind: TargetKind, key: string): Promise<{ versionNo: number | null; objectId: string | null } | null> {
  if (kind === 'config_parameter') {
    const p = await parameterByKey(ctx.tx, key);
    return p === null ? null : { versionNo: p.currentVersionNo, objectId: p.parameterId };
  }
  if (kind === 'feature_flag') {
    const f = await flagByKey(ctx.tx, key);
    return f === null ? null : { versionNo: f.currentVersionNo, objectId: f.flagId };
  }
  const s = await scheduleByName(ctx.tx, key);
  return s === null ? null : { versionNo: s.lockVersion, objectId: null };
}

/**
 * ApproveChange (26 §3.12, §4.8). The approver is never the proposer, and the target's current version must
 * still equal `base_version_no`, so an approval cannot silently overwrite a change made in between. The change
 * is applied in this transaction, with its Decision Record when the target is consequential.
 */
export const ApproveChange = defineCommand({
  name: 'platform.ApproveChange',
  input: z.object({ proposalId: z.uuid(), reasonCode: z.string().regex(/^CONFIG\/[a-z][a-z0-9_]{1,55}$/).default('CONFIG/config_change'), justification: reasonText, idempotencyKey }),
  output: z.object({ proposalId: z.uuid(), targetKind: z.string(), targetKey: z.string(), versionNo: z.number().int().nullable() }),
  consequential: true,
  reasonFamily: 'CONFIG',
  errors: errorsOf('selfApproval', 'conflict', 'notFound', 'valueInvalid'),
  authorize: (actor) => isStaffWith(actor, ROLES.configure),
  handler: async (ctx, input) => {
    const proposal = await proposalById(ctx.tx, input.proposalId);
    if (proposal === null) return pfail('notFound', { proposalId: input.proposalId });
    if (proposal.status !== 'pending') return pfail('conflict', { status: proposal.status });
    if (proposal.proposedByUserId !== null && proposal.proposedByUserId === ctx.actor.userId) return pfail('selfApproval');

    const change = proposal.proposedChange as Record<string, unknown>;

    if (proposal.targetKind === 'config_parameter') {
      const parameter = await parameterByKey(ctx.tx, proposal.targetKey);
      if (parameter === null) return pfail('notFound', { key: proposal.targetKey });
      if (parameter.currentVersionNo !== proposal.baseVersionNo) return pfail('conflict', { base: proposal.baseVersionNo, current: parameter.currentVersionNo });
      const value = change.value;
      if (!valueMatchesType(value, parameter.valueType)) return pfail('valueInvalid', { key: proposal.targetKey });
      const dr = parameter.isConsequential
        ? await ctx.recordDecision({
            action: 'CONFIG/change',
            reasonCode: input.reasonCode,
            reasoning: input.justification,
            subject: { type: 'config_parameter', id: parameter.parameterId },
            commitments: [],
            secondApproverUserId: proposal.proposedByUserId ?? undefined,
          })
        : null;
      if (dr !== null && !dr.ok) return dr;
      const effectiveFrom = (typeof change.effectiveFrom === 'string' ? change.effectiveFrom : ctx.now) as Instant;
      return ctx.asWriter('platform', (w) =>
        onceForKey(ctx, w, input.idempotencyKey, input, async () => {
          const appended = await appendParameterVersion(w, {
            parameterId: parameter.parameterId,
            value,
            effectiveFrom,
            reason: proposal.reason,
            setByUserId: proposal.proposedByUserId,
            secondApproverUserId: ctx.actor.userId,
            decisionRecordId: dr?.ok === true ? dr.value.decisionRecordId : null,
            baseVersionNo: proposal.baseVersionNo,
          });
          if (!appended.ok) return appended;
          const closed = await closeProposal(w, { proposalId: input.proposalId, status: 'approved', approvedByUserId: ctx.actor.userId, decisionRecordId: dr?.ok === true ? dr.value.decisionRecordId : null, reason: null });
          if (!closed.ok) return closed;
          await ctx.recordAudit({
            action: 'config_change',
            objectType: 'config_parameter',
            objectId: parameter.parameterId,
            details: { key: proposal.targetKey, phase: 'approved', version_no: appended.value.versionNo, proposal_id: input.proposalId },
          });
          // Emitted only when a Decision Record exists: the generated payload requires `decision_record_id`
          // (see SetConfigParameter for the same note and the contracts change it needs).
          if (dr !== null && dr.ok) {
            const emitted = await ctx.emit(
              PlatformConfigParameterChanged,
              { key: proposal.targetKey, version_no: appended.value.versionNo, effective_from: effectiveFrom, decision_record_id: dr.value.decisionRecordId },
              { aggregateId: parameter.parameterId },
            );
            if (!emitted.ok) return emitted;
          }
          return ok({ proposalId: input.proposalId, targetKind: proposal.targetKind, targetKey: proposal.targetKey, versionNo: appended.value.versionNo });
        }),
      );
    }

    if (proposal.targetKind === 'feature_flag') {
      const flag = await flagByKey(ctx.tx, proposal.targetKey);
      if (flag === null) return pfail('notFound', { key: proposal.targetKey });
      if (flag.currentVersionNo !== proposal.baseVersionNo) return pfail('conflict', { base: proposal.baseVersionNo, current: flag.currentVersionNo });
      const rules = flagRulesV1Schema.safeParse(change.rules);
      if (!rules.success) return pfail('flagRulesInvalid', { key: proposal.targetKey });
      const dr = await ctx.recordDecision({
        action: 'CONFIG/change',
        reasonCode: input.reasonCode,
        reasoning: input.justification,
        subject: { type: 'feature_flag', id: flag.flagId },
        commitments: [],
        secondApproverUserId: proposal.proposedByUserId ?? undefined,
      });
      if (!dr.ok) return dr;
      return ctx.asWriter('platform', (w) =>
        onceForKey(ctx, w, input.idempotencyKey, input, async () => {
          const appended = await appendFlagVersion(w, { flagId: flag.flagId, rules: rules.data, reason: proposal.reason, setByUserId: proposal.proposedByUserId, baseVersionNo: proposal.baseVersionNo });
          if (!appended.ok) return appended;
          const closed = await closeProposal(w, { proposalId: input.proposalId, status: 'approved', approvedByUserId: ctx.actor.userId, decisionRecordId: dr.value.decisionRecordId, reason: null });
          if (!closed.ok) return closed;
          await ctx.recordAudit({ action: 'flag_change', objectType: 'feature_flag', objectId: flag.flagId, details: { key: proposal.targetKey, phase: 'approved', version_no: appended.value.versionNo, proposal_id: input.proposalId } });
          const emitted = await ctx.emit(PlatformFeatureFlagChanged, { key: proposal.targetKey, version_no: appended.value.versionNo, kind: flag.kind }, { aggregateId: flag.flagId });
          if (!emitted.ok) return emitted;
          return ok({ proposalId: input.proposalId, targetKind: proposal.targetKind, targetKey: proposal.targetKey, versionNo: appended.value.versionNo });
        }),
      );
    }

    const schedule = await scheduleByName(ctx.tx, proposal.targetKey);
    if (schedule === null) return pfail('jobUnknown', { jobName: proposal.targetKey });
    if (schedule.lockVersion !== proposal.baseVersionNo) return pfail('conflict', { base: proposal.baseVersionNo, current: schedule.lockVersion });
    const dr = schedule.isCommitmentCritical
      ? await ctx.recordDecision({
          action: 'CONFIG/change',
          reasonCode: input.reasonCode,
          reasoning: input.justification,
          subject: { type: 'schedule', id: proposal.proposalId },
          commitments: ['C5'],
          secondApproverUserId: proposal.proposedByUserId ?? undefined,
        })
      : null;
    if (dr !== null && !dr.ok) return dr;
    const isEnabled = change.isEnabled === true;
    return ctx.asWriter('platform', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const set = await setScheduleEnabled(w, { jobName: proposal.targetKey, isEnabled, lockVersion: schedule.lockVersion });
        if (!set.ok) return set;
        const closed = await closeProposal(w, { proposalId: input.proposalId, status: 'approved', approvedByUserId: ctx.actor.userId, decisionRecordId: dr?.ok === true ? dr.value.decisionRecordId : null, reason: null });
        if (!closed.ok) return closed;
        await ctx.recordAudit({
          action: 'config_change',
          objectType: 'schedule',
          objectId: null,
          objectRef: proposal.targetKey,
          details: { job_name: proposal.targetKey, phase: 'approved', is_enabled: isEnabled, proposal_id: input.proposalId },
        });
        return ok({ proposalId: input.proposalId, targetKind: proposal.targetKind, targetKey: proposal.targetKey, versionNo: null });
      }),
    );
  },
});

export const RejectChange = defineCommand({
  name: 'platform.RejectChange',
  input: z.object({ proposalId: z.uuid(), reason: reasonText }),
  output: z.object({ proposalId: z.uuid() }),
  consequential: false,
  errors: errorsOf('conflict', 'notFound', 'selfApproval'),
  authorize: (actor) => isStaffWith(actor, ROLES.configure),
  handler: async (ctx, input) => {
    const proposal = await proposalById(ctx.tx, input.proposalId);
    if (proposal === null) return pfail('notFound', { proposalId: input.proposalId });
    if (proposal.status !== 'pending') return pfail('conflict', { status: proposal.status });
    return ctx.asWriter('platform', async (w) => {
      const closed = await closeProposal(w, { proposalId: input.proposalId, status: 'rejected', approvedByUserId: ctx.actor.userId, decisionRecordId: null, reason: input.reason });
      if (!closed.ok) return closed;
      await ctx.recordAudit({ action: 'config_change', objectType: proposal.targetKind, objectId: null, objectRef: proposal.targetKey, details: { phase: 'rejected', target_key: proposal.targetKey, proposal_id: input.proposalId, reason: input.reason } });
      return ok({ proposalId: input.proposalId });
    });
  },
});

export const WithdrawChange = defineCommand({
  name: 'platform.WithdrawChange',
  input: z.object({ proposalId: z.uuid(), reason: reasonText }),
  output: z.object({ proposalId: z.uuid() }),
  consequential: false,
  errors: errorsOf('conflict', 'notFound', 'selfApproval'),
  authorize: (actor) => isStaffWith(actor, ROLES.configure),
  handler: async (ctx, input) => {
    const proposal = await proposalById(ctx.tx, input.proposalId);
    if (proposal === null) return pfail('notFound', { proposalId: input.proposalId });
    if (proposal.status !== 'pending') return pfail('conflict', { status: proposal.status });
    // Only the proposer withdraws (§3.12); anyone else rejects.
    if (proposal.proposedByUserId !== ctx.actor.userId) return pfail('selfApproval', { reason: 'only_the_proposer_may_withdraw' });
    return ctx.asWriter('platform', async (w) => {
      const closed = await closeProposal(w, { proposalId: input.proposalId, status: 'withdrawn', approvedByUserId: null, decisionRecordId: null, reason: input.reason });
      if (!closed.ok) return closed;
      await ctx.recordAudit({ action: 'config_change', objectType: proposal.targetKind, objectId: null, objectRef: proposal.targetKey, details: { phase: 'withdrawn', target_key: proposal.targetKey, proposal_id: input.proposalId } });
      return ok({ proposalId: input.proposalId });
    });
  },
});

export const ExpireChangeProposals = defineCommand({
  name: 'platform.ExpireChangeProposals',
  input: z.object({}),
  output: z.object({ expiredCount: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, 'platform.expire_change_proposals'),
  handler: async (ctx) => {
    const expiredCount = await ctx.asWriter('platform', (w) => expireProposals(w));
    return ok({ expiredCount });
  },
});
