/**
 * Practitioner-side application queries (12 §5.2): GetApplyCard (E-01, M-05, E-16), GetPendingApplicationIntent
 * (11 sync), GetApplicationStatus (E-05, E-39, S-25), ListApplications (E-05 list, E-15). Visibility is RLS: the
 * owner policy on applications, steps and events; system for 11 and 22.
 */
import { defineQuery, ok, type ActorContext, type QueryContext } from '@pantheons/kernel';
import { GetApplicationStatus, GetApplyCard, GetPendingApplicationIntent, ListApplications } from '@pantheons/contracts/vetting';
import { nextOpenStep, planChecklist, progress } from '../domain/application';
import { utcDate } from '../domain/dates';
import { StepTemplatesV1 } from '../domain/schemas';
import { findActiveApplication, getApplication, listApplicationsOf, listEvents, listSteps, openIntentsForEmail } from '../infra/applications-repo';
import { listAttempts } from '../infra/attempts-repo';
import { clockDefinition } from '../infra/kernel';
import { readJson, readNumber } from '../infra/parameters';
import { getBandSchemesByIds, getVersionsByIds } from '../infra/qualifications-repo';
import { callUpstream, GetEngagementTerms, GetLegalDocument } from '../infra/upstream';
import { requirementRows, resolveTarget, targetQualifications } from '../commands/checklist';
import { bandLabel, decisionCards, stepViews, taxonomyLabels } from './views';

const signedInPractitioner = (actor: ActorContext) => actor.kind === 'practitioner' && actor.practitionerId !== undefined;

export const getApplyCard = defineQuery(GetApplyCard, {
  handler: async (ctx, input) => {
    const target = await resolveTarget(ctx, input);
    // 23 answers null when the agreement has no version in force (C19: no version, no Apply button).
    const agreement = await callUpstream(ctx.query, ctx.tx, GetLegalDocument, { documentKey: 'practitioner_agreement' });
    const windowDays = await (async () => {
      const def = await clockDefinition(ctx.tx, 'SLA-APP-DECIDE');
      if (!def) return null;
      const v = await readNumber(ctx, def.targetParameterKey);
      return v.ok ? v.value : null;
    })();
    const base = {
      target: { ...input, fieldId: target.ok ? target.value.fieldId : null, title: target.ok ? target.value.title : null },
      agreementVersionId: agreement.available && agreement.value !== null ? agreement.value.versionId : null,
      decisionWindowBusinessDays: windowDays,
    };
    if (!target.ok) return ok({ ...base, status: 'unavailable' as const, closedOn: null, steps: [], c1ThresholdSeconds: null, alreadyAppliedRef: null });
    const quals = await targetQualifications(ctx, target.value);
    const requirements = await requirementRows({ ...ctx, now: ctx.now }, target.value, quals);
    const templates = await readJson(ctx, 'vetting.step_templates', StepTemplatesV1);
    const threshold = await readNumber(ctx, 'C1.unpaid_step_max_seconds');
    let steps: Awaited<ReturnType<typeof stepViews>> = [];
    if (templates.ok) {
      // Preview only: when C1 is not yet available the rows are listed without the unpaid threshold (null on the card).
      const plan = planChecklist({ requirements, templates: templates.value, thresholdSeconds: threshold.ok ? threshold.value : Number.MAX_SAFE_INTEGER, facts: new Map() });
      if (plan.ok) {
        const names = new Map(quals.map((q) => [q.qualification.id, q.qualification.name]));
        steps = plan.steps.map((p) => ({
          stepId: null, kind: p.kind, groupKey: p.groupKey, requirement: p.requirement, status: p.status, lockReasonKey: p.lockReasonKey, isPaid: p.isPaid,
          payRate: p.payRate ? { minor: p.payRate.minor.toString(), currency: p.payRate.currency, unit: 'hour' as const } : null,
          estimateMinSeconds: p.estimateMinSeconds, estimateMaxSeconds: p.estimateMaxSeconds, subjectId: p.subjectId, subjectName: p.subjectId ? (names.get(p.subjectId) ?? null) : null,
          reusedDoneAt: null, doneAt: null, waitingDetailKey: null, c1ThresholdSeconds: threshold.ok ? threshold.value : 0,
        }));
      }
    }
    let alreadyAppliedRef: string | null = null;
    if (signedInPractitioner(ctx.actor)) alreadyAppliedRef = (await findActiveApplication(ctx.tx, ctx.actor.practitionerId as string, target.value.panelId, target.value.engagementId))?.ref ?? null;
    return ok({ ...base, status: target.value.isOpen ? ('open' as const) : ('closed' as const), closedOn: target.value.closedOn, steps, c1ThresholdSeconds: threshold.ok ? threshold.value : null, alreadyAppliedRef });
  },
});

export const getPendingApplicationIntent = defineQuery(GetPendingApplicationIntent, {
  authorize: (actor) => actor.kind === 'system',
  handler: async (ctx, input) => {
    const intent = (await openIntentsForEmail(ctx.tx, input.emailSha256, ctx.now))[0];
    return ok(intent ? { intentId: intent.id, displayName: intent.displayName, linkedinUrl: intent.linkedinUrl, registryUrl: intent.registryUrl, targetType: intent.targetType, engagementId: intent.engagementId, panelId: intent.panelId } : null);
  },
});

async function targetTitle(ctx: Pick<QueryContext, 'query' | 'tx'>, app: { targetType: 'engagement' | 'panel'; engagementId: string | null; panelId: string }): Promise<string | null> {
  if (app.targetType === 'engagement' && app.engagementId) {
    const t = await callUpstream(ctx.query, ctx.tx, GetEngagementTerms, { engagementId: app.engagementId });
    return t.available ? (t.value.title ?? null) : null;
  }
  // 14 publishes no human panel name by id: `GetPanelOutlook` is practitioner-scoped and carries a lexicon
  // `displayNameKey`, and `GetPanelStatus` is keyed by slug. The lede falls back to the field label rather than
  // print a lexicon key (E-05). Gap reported to 14.
  return null;
}

export const getApplicationStatus = defineQuery(GetApplicationStatus, {
  authorize: (actor) => signedInPractitioner(actor) || actor.kind === 'system' || actor.kind === 'staff',
  handler: async (ctx, input) => {
    const app = await getApplication(ctx.tx, input.applicationId);
    if (!app) return ok(null);
    const [steps, events, labels] = await Promise.all([listSteps(ctx.tx, [app.id]), listEvents(ctx.tx, app.id), taxonomyLabels(ctx)]);
    const views = await stepViews(ctx, steps);
    const attempts = await listAttempts(ctx.tx, { practitionerId: app.practitionerId });
    const relevant = attempts.find((a) => a.applicationId === app.id || steps.some((s) => s.subjectId === a.qualificationId));
    const versions = await getVersionsByIds(ctx.tx, attempts.map((a) => a.qualificationVersionId));
    const schemes = await getBandSchemesByIds(ctx.tx, [...versions.values()].map((v) => v.bandSchemeId));
    const allBands = [...schemes.values()].flatMap((s) => s.bands);
    const cards = await decisionCards(ctx, [app.id], (code) => bandLabel(allBands, code));
    const decisions = cards.get(app.id) ?? [];
    const current = [...decisions].reverse().find((d) => d.outcome !== 'need_info') ?? null;
    const lastInfo = [...decisions].reverse().find((d) => d.outcome === 'need_info') ?? null;
    const infoEvent = [...events].reverse().find((e) => e.kind === 'information_requested');
    const membershipEvent = [...events].reverse().find((e) => e.kind === 'panel_admitted' || e.kind === 'panel_waitlisted');
    const next = nextOpenStep(steps);
    return ok({
      applicationId: app.id, ref: app.ref, practitionerId: app.practitionerId, targetType: app.targetType, engagementId: app.engagementId, panelId: app.panelId, fieldId: app.fieldId,
      fieldLabel: labels.get(app.fieldId) ?? null, targetTitle: await targetTitle(ctx, app), status: app.status, blockedReason: app.blockedReason, decisionDueOn: app.decisionDueOn,
      isOverdue: app.isOverdue, isPaused: app.status === 'information_requested', completedAt: app.completedAt, withdrawnAt: app.withdrawnAt, createdAt: app.createdAt,
      steps: views, progress: progress(steps), nextStepKind: next?.kind ?? null,
      timeline: events.map((e) => ({ kind: e.kind, stepKind: e.stepKind, occurredAt: e.occurredAt })),
      currentDecision: app.status === 'decided' ? current : null,
      informationRequest: app.status === 'information_requested' && lastInfo ? { itemKind: String(infoEvent?.facts['item_kind'] ?? 'clarification'), label: lastInfo.whatWouldChange ?? '', detail: null, respondBy: typeof infoEvent?.facts['respond_by'] === 'string' ? (infoEvent.facts['respond_by'] as string) : null } : null,
      membership: membershipEvent ? (membershipEvent.kind === 'panel_admitted' ? 'admitted' : 'waitlisted') : null,
      qualificationAttemptId: relevant?.id ?? null,
    });
  },
});

export const listApplications = defineQuery(ListApplications, {
  authorize: signedInPractitioner,
  handler: async (ctx) => {
    const apps = await listApplicationsOf(ctx.tx, ctx.actor.practitionerId as string);
    const steps = await listSteps(ctx.tx, apps.map((a) => a.id));
    const labels = await taxonomyLabels(ctx);
    const cards = await decisionCards(ctx, apps.map((a) => a.id), () => null);
    void utcDate;
    return ok(
      await Promise.all(
        apps.map(async (a) => {
          const mine = steps.filter((s) => s.applicationId === a.id);
          const decision = [...(cards.get(a.id) ?? [])].reverse().find((d) => d.outcome !== 'need_info');
          return {
            applicationId: a.id, ref: a.ref, targetType: a.targetType, fieldLabel: labels.get(a.fieldId) ?? null, targetTitle: await targetTitle(ctx, a), status: a.status,
            nextStepKind: nextOpenStep(mine)?.kind ?? null, decisionDueOn: a.decisionDueOn, isOverdue: a.isOverdue, createdAt: a.createdAt, outcome: a.status === 'decided' ? (decision?.outcome ?? null) : null,
          };
        }),
      ),
    );
  },
});
