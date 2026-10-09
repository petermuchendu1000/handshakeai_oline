/**
 * vetting.StartApplication (12 §5.1, §3.1, §4.1; E-01, E-16, M-05). A practitioner applies, or the system converts
 * an intent after 11 created the practitioner. Builds the checklist snapshot with the C1 guard, checks the declared
 * residence (`blocked_reason = jurisdiction`, a person decides; never auto-declined), writes the timeline and emits
 * `vetting.application.started` (22 sends S-25.1).
 */
import { defineCommand, ok, type CommandContext, type Result } from '@pantheons/kernel';
import { VettingApplicationStarted } from '@pantheons/contracts/vetting';
import { z } from 'zod';
import { APPLICATION_SOURCES, isApplicantWorkDone, planChecklist, type BlockedReason } from '../domain/application';
import { utcDate } from '../domain/dates';
import { resolveEligibility } from '../domain/eligibility';
import { appendEvent, findActiveApplication, insertApplication, insertSteps } from '../infra/applications-repo';
import { currentEligibility } from '../infra/other-repos';
import { callUpstream, GetStandingStatus } from '../infra/upstream';
import { clockDefinition } from '../infra/kernel';
import { readNumber } from '../infra/parameters';
import { checklistConfig, completeApplication, gatherFacts, requirementRows, resolveTarget, targetQualifications } from './checklist';
import { getApplication } from '../infra/applications-repo';
import { errorsOf, isPractitioner, isSystemFor, vfail } from './support';

export const startApplicationInput = z.object({
  targetType: z.enum(['engagement', 'panel']),
  engagementId: z.uuid().nullable(),
  panelId: z.uuid().nullable(),
  source: z.enum(APPLICATION_SOURCES),
  idempotencyKey: z.string().min(8).max(100),
  /** System callers (intent conversion) name the practitioner; a practitioner acts on themself. */
  practitionerId: z.uuid().optional(),
});

export const StartApplication = defineCommand({
  name: 'vetting.StartApplication',
  input: startApplicationInput,
  output: z.object({ applicationId: z.uuid(), ref: z.string(), status: z.string() }),
  consequential: false,
  errors: errorsOf('targetClosed', 'alreadyApplied', 'c1StepTemplateInvalid', 'restricted', 'dependencyUnavailable'),
  authorize: (actor, input) => (isPractitioner(actor) && (input.practitionerId === undefined || input.practitionerId === actor.practitionerId)) || (isSystemFor(actor, ['vetting.convert_intent', 'vetting.on_practitioner_created']) && input.practitionerId !== undefined),
  handler: (ctx, input) => startApplication(ctx, { ...input, practitionerId: input.practitionerId ?? (ctx.actor.practitionerId as string) }),
});

export async function startApplication(ctx: CommandContext, input: z.output<typeof startApplicationInput> & { practitionerId: string }): Promise<Result<{ applicationId: string; ref: string; status: string }>> {
  const target = await resolveTarget(ctx, input);
  if (!target.ok) return target;
  if (!target.value.isOpen) return vfail('targetClosed', { closedOn: target.value.closedOn, panelId: target.value.panelId });

  const existing = await findActiveApplication(ctx.tx, input.practitionerId, target.value.panelId, target.value.engagementId);
  if (existing) return vfail('alreadyApplied', { ref: existing.ref, applicationId: existing.id });

  // Restricted from `applications` scope (18 GetStandingStatus); fail closed when 18 cannot answer.
  const standing = await callUpstream(ctx.query, ctx.tx, GetStandingStatus, { practitionerId: input.practitionerId });
  if (!standing.available) return vfail('dependencyUnavailable', { query: 'standing.GetStandingStatus', code: standing.code });
  if (standing.value.activeScopes.includes('applications') || standing.value.activeScopes.includes('account')) return vfail('restricted');

  const config = await checklistConfig(ctx);
  if (!config.ok) return config;
  const quals = await targetQualifications(ctx, target.value);
  const requirements = await requirementRows(ctx, target.value, quals);
  const { facts, residenceCountryCode } = await gatherFacts(ctx, input.practitionerId, ctx.now, quals, utcDate(ctx.now));
  const plan = planChecklist({ requirements, templates: config.value.templates, thresholdSeconds: config.value.thresholdSeconds, facts });
  // C1 fails closed (VET-4): the step template is blocked and supply ops alerted through the error report.
  if (!plan.ok) return vfail('c1StepTemplateInvalid', { violations: plan.violations.map((v) => `${v.kind}:${v.estimateMaxSeconds}>${v.thresholdSeconds}`) });

  let blockedReason: BlockedReason | null = plan.steps.some((s) => s.blocks === 'credential_unverifiable') ? 'credential_unverifiable' : null;
  if (residenceCountryCode !== null) {
    const answer = resolveEligibility(await currentEligibility(ctx.tx, residenceCountryCode), residenceCountryCode, null);
    if (answer.listed && answer.eligibility !== 'eligible') blockedReason = 'jurisdiction';
  }

  const windowDays = await decisionWindowBusinessDays(ctx);
  const created = await ctx.asWriter('vetting', async (w) => {
    const app = await insertApplication(w, { practitionerId: input.practitionerId, targetType: target.value.targetType, engagementId: target.value.engagementId, panelId: target.value.panelId, fieldId: target.value.fieldId, source: input.source, blockedReason });
    await insertSteps(w, app.id, plan.steps);
    await appendEvent(w, { applicationId: app.id, kind: 'applied', occurredAt: ctx.now, facts: { source: input.source } });
    const emitted = await ctx.emit(
      VettingApplicationStarted,
      {
        application_id: app.id, ref: app.ref, target_type: target.value.targetType, ...(target.value.engagementId ? { engagement_id: target.value.engagementId } : {}),
        panel_id: target.value.panelId, field_id: target.value.fieldId, source: input.source, decision_window_business_days: windowDays,
      },
      { aggregateId: app.id, subjectPractitionerId: input.practitionerId, tenantId: target.value.labOrgId },
    );
    if (!emitted.ok) return emitted;
    return ok(app);
  });
  if (!created.ok) return created;

  // Every required step already done (all reused): the application goes straight to a person.
  if (isApplicantWorkDone(plan.steps)) {
    const row = await getApplication(ctx.tx, created.value.id);
    if (row) {
      const def = await clockDefinition(ctx.tx, 'SLA-APP-DECIDE');
      const done = await ctx.asWriter('vetting', (w) => completeApplication(ctx, w, row, def));
      if (!done.ok) return done;
      return ok({ applicationId: created.value.id, ref: created.value.ref, status: done.value.completed ? 'under_review' : 'in_progress' });
    }
  }
  return ok({ applicationId: created.value.id, ref: created.value.ref, status: 'in_progress' });
}

/** The published decision window: the `SLA-APP-DECIDE` target (26 definition, D-39), or null before 26 defines it. */
export async function decisionWindowBusinessDays(ctx: Pick<CommandContext, 'tx' | 'getParameter' | 'now'>): Promise<number | null> {
  const def = await clockDefinition(ctx.tx, 'SLA-APP-DECIDE');
  if (def === null) return null;
  const v = await readNumber(ctx, def.targetParameterKey);
  return v.ok ? v.value : null;
}
