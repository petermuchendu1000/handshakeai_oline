/**
 * The checklist service shared by StartApplication, RefreshApplicationChecklist, MarkApplicationComplete and the
 * qualification commands (12 §4.1, §4.2). Runs inside a command's transaction: upstream reads in the actor's base
 * role, writes through `ctx.asWriter('vetting', …)`.
 */
import { ok, type CommandContext, type Result } from '@pantheons/kernel';
import { VettingApplicationChecklistReopened, VettingApplicationCompleted, VettingQualificationInvited } from '@pantheons/contracts/vetting';
import { factKey, isApplicantWorkDone, mergeChecklist, planChecklist, type RequirementRow, type StepFact } from '../domain/application';
import { utcDate } from '../domain/dates';
import { meetsBand } from '../domain/qualification';
import { StepTemplatesV1, type StepTemplates } from '../domain/schemas';
import { appendEvent, insertSteps, listEvents, listSteps, markStepsNotRequired, updateApplication, updateStep, type ApplicationRow } from '../infra/applications-repo';
import { currentResults, listAttempts } from '../infra/attempts-repo';
import { clockDefinition, pauseClock, resumeClock, startClock, type ClockDefinitionFacts } from '../infra/kernel';
import { readJson, readNumber, readNumberWithVersion } from '../infra/parameters';
import { getBandSchemesByIds, getVersionsByIds, linksForEngagement, listQualifications, type QualificationRow, type VersionRow } from '../infra/qualifications-repo';
import { callUpstream, GetEngagementTerms, GetIdentitySummary, GetPanelCapacity, GetPanelFacts, GetPanelField, GetRateCard, GetReusableSteps } from '../infra/upstream';
import { vfail } from './support';

export interface ResolvedTarget {
  readonly targetType: 'engagement' | 'panel';
  readonly engagementId: string | null;
  readonly panelId: string;
  readonly fieldId: string;
  readonly labOrgId: string | null;
  readonly title: string | null;
  readonly isOpen: boolean;
  readonly closedOn: string | null;
  readonly backgroundCheckRequired: boolean;
  readonly phoneRequired: boolean;
  readonly workAuthorisationRequired: boolean;
}

/**
 * The target's facts from its owner: 13 for an engagement (fail closed: application not started), 14 for a panel.
 * A missing owner answer is VETTING.DEPENDENCY_UNAVAILABLE; a closed target is VETTING.TARGET_CLOSED.
 */
export async function resolveTarget(ctx: Pick<CommandContext, 'query' | 'tx'>, t: { targetType: 'engagement' | 'panel'; engagementId: string | null; panelId: string | null }): Promise<Result<ResolvedTarget>> {
  if (t.targetType === 'engagement') {
    if (t.engagementId === null) return vfail('engagementNotFound');
    const terms = await callUpstream(ctx.query, ctx.tx, GetEngagementTerms, { engagementId: t.engagementId });
    if (!terms.available) return vfail('dependencyUnavailable', { query: 'labs.GetEngagementTerms', code: terms.code });
    const v = terms.value;
    // 13 answers `fieldId: uuid | null` (null only when the requirements carry no field, which DefineEngagement
    // does not allow): fail rather than plan a checklist against no field.
    if (v.fieldId === null) return vfail('dependencyUnavailable', { query: 'labs.GetEngagementTerms', reason: 'no_field' });
    // 12 §3.1 `applications.panel_id`: "Always set: the engagement's field panel, or the panel applied to", and
    // `vetting.applications.panel_id` is `not null`. 13 holds no panel column and no event gives it one (R-021), so
    // the panel of an engagement target is 14's `GetPanelFacts` **by field** — the input 14 published for exactly
    // this call ("`fieldId` as an alternative input is what an engagement-target application needs",
    // `packages/contracts/src/staffing/descriptors.ts` `GetPanelFacts`).
    //
    // This used to read `t.panelId` and fail closed when it was null. No production caller supplies one for an
    // engagement: `apps/web/app/(app)/app-shell/_vetting/actions.ts` hardcodes `panelId: null`, `flows/apply.ts`
    // `applySignedIn` sends the target id as `panelId` only for a panel target, and an engagement intent stores
    // none. So every engagement application refused with `VETTING.DEPENDENCY_UNAVAILABLE` and the E-01 card
    // (`queries/applications.ts` `getApplyCard`) rendered `status: 'unavailable'` — the whole Apply path, for the
    // one target type the listing offers. A caller-supplied panel still wins, which is how the stored `panel_id`
    // of an existing application keeps its panel on every later refresh (`refreshChecklist` below).
    let panelId = t.panelId;
    if (panelId === null) {
      const panel = await callUpstream(ctx.query, ctx.tx, GetPanelFacts, { fieldId: v.fieldId });
      if (!panel.available) return vfail('dependencyUnavailable', { query: 'staffing.GetPanelFacts', code: panel.code });
      // 14 answers `panel: null` when the field has no panel yet. There is nothing to apply to, and nothing this
      // module can invent: the application's panel is append-only once written.
      if (panel.value.panel === null) return vfail('dependencyUnavailable', { query: 'staffing.GetPanelFacts', reason: 'no_panel_for_field' });
      panelId = panel.value.panel.panelId;
    }
    return ok({
      targetType: 'engagement', engagementId: t.engagementId, panelId, fieldId: v.fieldId, labOrgId: v.labOrgId, title: v.title,
      isOpen: v.status === 'open', closedOn: v.closedAt !== null ? v.closedAt.slice(0, 10) : v.closesOn,
      // 13 publishes neither `background_check_required` nor `phone_required` on its terms (only
      // `workAuthorisationRequired`): both read false until 13 answers them, so a client-required background check
      // is missing from the checklist. Recorded in 13's own document as §11 Q-25, with the proposal that it joins
      // the versioned `engagementRequirements`; 11's `on_offer_accepted` is inert on the same missing fact.
      backgroundCheckRequired: false,
      phoneRequired: false, workAuthorisationRequired: v.workAuthorisationRequired,
    });
  }
  if (t.panelId === null) return vfail('notFound', { target: 'panel' });
  // 14's published `GetPanelOutlook` takes no input and answers the calling practitioner's own memberships
  // (`authorize: isPractitioner`), so a panel's facts by id come from `GetPanelField` (system) and
  // `GetPanelCapacity` (system, supply_ops, delivery_lead, vetting_reviewer). 14 publishes no human panel name by
  // id — only a `displayNameKey` on the practitioner-facing answer — so the title stays null rather than render a
  // lexicon key to an applicant. Gap reported to 14.
  const field = await callUpstream(ctx.query, ctx.tx, GetPanelField, { panelId: t.panelId });
  if (!field.available) return vfail('dependencyUnavailable', { query: 'staffing.GetPanelField', code: field.code });
  const capacity = await callUpstream(ctx.query, ctx.tx, GetPanelCapacity, { panelId: t.panelId });
  if (!capacity.available) return vfail('dependencyUnavailable', { query: 'staffing.GetPanelCapacity', code: capacity.code });
  return ok({
    targetType: 'panel', engagementId: null, panelId: t.panelId, fieldId: field.value.fieldId, labOrgId: null, title: null, isOpen: capacity.value.intakeStatus !== 'closed',
    closedOn: null, backgroundCheckRequired: false, phoneRequired: false, workAuthorisationRequired: true,
  });
}

export interface ChecklistConfig {
  readonly templates: StepTemplates;
  readonly thresholdSeconds: number;
}

/** Step templates (`vetting.step_templates`) and the C1 threshold (`C1.unpaid_step_max_seconds`, D-01). Fails closed. */
export async function checklistConfig(ctx: Pick<CommandContext, 'getParameter' | 'now'>): Promise<Result<ChecklistConfig>> {
  const templates = await readJson(ctx, 'vetting.step_templates', StepTemplatesV1);
  if (!templates.ok) return templates;
  const threshold = await readNumber(ctx, 'C1.unpaid_step_max_seconds');
  if (!threshold.ok) return threshold;
  return ok({ templates: templates.value, thresholdSeconds: threshold.value });
}

export interface TargetQualification {
  readonly qualification: QualificationRow;
  readonly version: VersionRow;
  readonly acceptedBandCode: string;
}

/** Qualifications the target requires: the engagement's links (E-11 "used by"), or the field's active ones for a panel. */
export async function targetQualifications(ctx: Pick<CommandContext, 'tx'>, target: Pick<ResolvedTarget, 'targetType' | 'engagementId' | 'fieldId'>): Promise<TargetQualification[]> {
  let quals: QualificationRow[];
  let accepted = new Map<string, string>();
  if (target.targetType === 'engagement' && target.engagementId !== null) {
    const links = await linksForEngagement(ctx.tx, target.engagementId);
    accepted = new Map(links.map((l) => [l.qualificationId, l.acceptedBandCode]));
    quals = links.length > 0 ? await listQualifications(ctx.tx, { ids: links.map((l) => l.qualificationId) }) : [];
  } else {
    // [decided in build] a panel requires every active qualification of its field with a published version.
    quals = (await listQualifications(ctx.tx, { fieldId: target.fieldId })).filter((q) => q.status === 'active');
  }
  const versions = await getVersionsByIds(ctx.tx, quals.map((q) => q.currentVersionId).filter((v): v is string => v !== null));
  const out: TargetQualification[] = [];
  for (const q of quals) {
    const v = q.currentVersionId ? versions.get(q.currentVersionId) : undefined;
    if (!v || v.status !== 'published') continue;
    out.push({ qualification: q, version: v, acceptedBandCode: accepted.get(q.id) ?? v.thresholdBandCode });
  }
  return out;
}

export async function requirementRows(ctx: Pick<CommandContext, 'query' | 'tx' | 'now'>, target: ResolvedTarget, quals: readonly TargetQualification[]): Promise<RequirementRow[]> {
  const rows: RequirementRow[] = [
    { kind: 'profile', requirement: 'required', subjectType: null, subjectId: null },
    { kind: 'credentials', requirement: 'required', subjectType: null, subjectId: null },
    { kind: 'availability', requirement: 'required', subjectType: null, subjectId: null },
    { kind: 'identity', requirement: 'required', subjectType: null, subjectId: null },
  ];
  if (target.workAuthorisationRequired) rows.push({ kind: 'work_authorisation', requirement: 'required', subjectType: null, subjectId: null });
  rows.push({ kind: 'phone', requirement: target.phoneRequired ? 'required' : 'optional', subjectType: null, subjectId: null });
  if (target.backgroundCheckRequired) rows.push({ kind: 'background_check', requirement: 'client_required', subjectType: 'background_check', subjectId: null });
  for (const q of quals) {
    const rate = await callUpstream(ctx.query, ctx.tx, GetRateCard, { paySubject: 'qualification', fieldId: q.qualification.fieldId, level: null, payLocationGroup: null, at: ctx.now });
    const payRate = rate.available && rate.value !== null ? { minor: BigInt(String(rate.value.rateMinor)), currency: rate.value.currency.toUpperCase(), unit: 'hour' as const } : null;
    rows.push({
      kind: q.version.format === 'conversation' ? 'screening_conversation' : 'qualification',
      requirement: 'required',
      subjectType: 'qualification',
      subjectId: q.qualification.id,
      estimateMinSeconds: q.version.estimateMinSeconds,
      estimateMaxSeconds: q.version.estimateMaxSeconds,
      isPaid: true, // C1: every qualification is paid (its version cannot publish without a rate card)
      payRate,
    });
  }
  return rows;
}

/**
 * 11's reusable-step statuses mapped to 12's step facts (12 §4.2). 11 answers `attention` and `with_a_person`
 * where 12's planner says `needs_attention` and `waiting`; the local descriptor this replaces declared 12's own
 * names on 11's answer, so every answer failed the re-parse and the checklist never saw a single step fact.
 */
const REUSABLE_STEP_STATUS: Record<'not_started' | 'in_progress' | 'done' | 'attention' | 'with_a_person', StepFact['status']> = {
  not_started: 'not_started',
  in_progress: 'in_progress',
  done: 'done',
  attention: 'needs_attention',
  with_a_person: 'waiting',
};

/** Facts from 11 and from this module's own attempts and results; `profileAvailable = false` keeps 11's rows as they are. */
export async function gatherFacts(
  ctx: Pick<CommandContext, 'query' | 'tx'>,
  practitionerId: string,
  applicationCreatedAt: string | null,
  quals: readonly TargetQualification[],
  today: string,
  hint?: { kind: 'phone'; status: 'done' } | null,
): Promise<{ facts: Map<string, StepFact>; profileAvailable: boolean; residenceCountryCode: string | null }> {
  const facts = new Map<string, StepFact>();
  const reusable = await callUpstream(ctx.query, ctx.tx, GetReusableSteps, { practitionerId });
  if (reusable.available) {
    for (const s of reusable.value) {
      const doneAt = s.doneAt ?? null;
      // 11's statuses are its own (`attention`, `with_a_person`); it answers no waiting-detail key, and no
      // `availability` or `phone` step (12 plans both as rows of its own). Gap reported to 11.
      facts.set(s.kind, { status: REUSABLE_STEP_STATUS[s.status], doneAt, waitingDetailKey: null, reused: doneAt !== null && applicationCreatedAt !== null && doneAt < applicationCreatedAt });
    }
  }
  if (hint?.kind === 'phone') facts.set('phone', { status: 'done', doneAt: null });
  if (quals.length > 0) {
    const attempts = await listAttempts(ctx.tx, { practitionerId });
    const results = await currentResults(ctx.tx, { attemptIds: attempts.map((a) => a.id) });
    const schemes = await getBandSchemesByIds(ctx.tx, quals.map((q) => q.version.bandSchemeId));
    for (const q of quals) {
      const key = factKey(q.version.format === 'conversation' ? 'screening_conversation' : 'qualification', q.qualification.id);
      const mine = attempts.filter((a) => a.qualificationId === q.qualification.id);
      const bands = schemes.get(q.version.bandSchemeId)?.bands ?? [];
      const qualified = results.find((r) => mine.some((a) => a.id === r.attemptId) && r.outcome === 'qualified' && meetsBand(bands, r.bandCode, q.acceptedBandCode) && (r.validUntil === null || r.validUntil >= today));
      if (qualified) {
        facts.set(key, { status: 'done', doneAt: qualified.issuedAt, reused: applicationCreatedAt !== null && qualified.issuedAt < applicationCreatedAt });
        continue;
      }
      const latest = mine[0];
      if (!latest) continue;
      if (latest.status === 'in_progress') facts.set(key, { status: 'in_progress', doneAt: null });
      else if (latest.status === 'submitted' || latest.status === 'graded') facts.set(key, { status: 'waiting', doneAt: null, waitingDetailKey: 'result_pending' });
      else if (latest.status === 'result_issued') {
        // Not qualified: the step is done and a person decides with the band and reasons (12 §3.2, C8).
        const r = results.find((x) => x.attemptId === latest.id);
        facts.set(key, { status: 'done', doneAt: r?.issuedAt ?? null });
      }
    }
  }
  // The residence country is 11's `GetIdentitySummary` (11 §5.2, published for 12), not a field of the step facts.
  const identity = await callUpstream(ctx.query, ctx.tx, GetIdentitySummary, { practitionerId });
  return { facts, profileAvailable: reusable.available, residenceCountryCode: identity.available ? identity.value.residenceCountry : null };
}

export interface ApplyOutcome {
  readonly completed: boolean;
  readonly reopened: boolean;
  readonly completionBlocked: string | null;
}

/**
 * Plans, merges and writes the checklist of an open application, then moves the application: complete
 * (`in_progress → under_review`) or reopened (`under_review → in_progress`, clock paused with a `CLOCK/pause` DR).
 */
export async function applyChecklist(ctx: CommandContext, app: ApplicationRow, options: { hint?: { kind: 'phone'; status: 'done' } | null; config?: ChecklistConfig } = {}): Promise<Result<ApplyOutcome>> {
  let config = options.config;
  if (config === undefined) {
    const loaded = await checklistConfig(ctx);
    if (!loaded.ok) return loaded;
    config = loaded.value;
  }
  const target = await resolveTarget(ctx, { targetType: app.targetType, engagementId: app.engagementId, panelId: app.panelId });
  // The target's owner is unavailable: keep the snapshot as it is (12 §8 "E-05 shows last known status").
  const targetFacts: ResolvedTarget = target.ok ? target.value : { targetType: app.targetType, engagementId: app.engagementId, panelId: app.panelId, fieldId: app.fieldId, labOrgId: null, title: null, isOpen: true, closedOn: null, backgroundCheckRequired: false, phoneRequired: false, workAuthorisationRequired: true };
  const quals = await targetQualifications(ctx, targetFacts);
  const requirements = await requirementRows(ctx, targetFacts, quals);
  const existing = await listSteps(ctx.tx, [app.id]);
  const { facts, profileAvailable } = await gatherFacts(ctx, app.practitionerId, app.createdAt, quals, utcDate(ctx.now), options.hint ?? null);
  if (!profileAvailable) {
    for (const e of existing) if (e.kind !== 'qualification' && e.kind !== 'screening_conversation' && e.kind !== 'decision' && !facts.has(e.kind)) {
      facts.set(e.kind, { status: e.status === 'done' ? 'done' : e.status === 'waiting_on_us' ? 'waiting' : e.status === 'needs_attention' ? 'needs_attention' : e.status === 'in_progress' ? 'in_progress' : 'not_started', doneAt: e.doneAt ?? e.reusedDoneAt, reused: e.reusedDoneAt !== null });
    }
  }
  // Keep requirements the snapshot already has when the owner cannot be read (never drop rows silently).
  const plan = planChecklist({ requirements: target.ok ? requirements : mergeKnownRequirements(requirements, existing), templates: config.templates, thresholdSeconds: config.thresholdSeconds, facts });
  if (!plan.ok) return vfail(existing.length === 0 ? 'c1StepTemplateInvalid' : 'c1UnpaidStepOverThreshold', { violations: plan.violations.map((v) => `${v.kind}:${v.estimateMaxSeconds}>${v.thresholdSeconds}`) });
  const merge = mergeChecklist(
    existing.map((e) => ({ id: e.id, kind: e.kind, subjectId: e.subjectId, requirement: e.requirement, status: e.status, doneAt: e.doneAt, reusedDoneAt: e.reusedDoneAt })),
    plan.steps,
  );
  const credentialBlocked = plan.steps.some((s) => s.blocks === 'credential_unverifiable');
  const appClock = app.status === 'in_progress' && app.slaClockId === null ? await clockDefinition(ctx.tx, 'SLA-APP-DECIDE') : null;
  const clock = await applicationClock(ctx.tx, app);

  return ctx.asWriter('vetting', async (w) => {
    await insertSteps(w, app.id, merge.inserts);
    for (const u of merge.updates) await updateStep(w, u.id, u.step);
    await markStepsNotRequired(w, merge.notRequired);
    for (const kind of merge.newlyDone) await appendEvent(w, { applicationId: app.id, kind: 'step_done', stepKind: kind, occurredAt: ctx.now });
    for (const kind of merge.newlyNeedsAttention) await appendEvent(w, { applicationId: app.id, kind: 'step_needs_attention', stepKind: kind, occurredAt: ctx.now });

    // S-25.3: the qualification step unlocked (or was added unlocked) on this checklist.
    const before = new Map(existing.map((e) => [factKey(e.kind, e.subjectId), e.status]));
    for (const s of plan.steps) {
      if ((s.kind === 'qualification' || s.kind === 'screening_conversation') && s.subjectId !== null && s.status === 'not_started' && before.get(factKey(s.kind, s.subjectId)) !== 'not_started') {
        const emitted = await ctx.emit(VettingQualificationInvited, { application_id: app.id, qualification_id: s.subjectId, estimate_min_seconds: s.estimateMinSeconds, estimate_max_seconds: s.estimateMaxSeconds }, { aggregateId: s.subjectId, subjectPractitionerId: app.practitionerId });
        if (!emitted.ok) return emitted;
      }
    }

    if (credentialBlocked && app.blockedReason === null) await updateApplication(w, app.id, { blockedReason: 'credential_unverifiable' });

    if (app.status === 'under_review' && merge.newRequiredStep !== null) {
      // A requirement was added before the decision: back to in_progress, the clock paused with a DR (12 §3.1).
      let pauseDr: string | null = null;
      if (app.slaClockId !== null && clock.state === 'running' && !app.isOverdue) {
        const dr = await ctx.recordDecision({ action: 'CLOCK/application_pause', reasonCode: 'CLOCK/requirements_changed', reasoning: `A required step (${merge.newRequiredStep}) was added to the application's target before a decision.`, subject: { type: 'application', id: app.id }, subjectPractitionerId: app.practitionerId, commitments: ['C8'] });
        if (!dr.ok) return dr;
        await pauseClock(w, app.slaClockId, 'requirements_changed', dr.value.decisionRecordId, ctx.actor);
        pauseDr = dr.value.decisionRecordId;
      }
      await updateApplication(w, app.id, { status: 'in_progress', checklistVersion: app.checklistVersion + 1 });
      await appendEvent(w, { applicationId: app.id, kind: 'checklist_reopened', stepKind: merge.newRequiredStep, occurredAt: ctx.now, facts: { checklist_version: app.checklistVersion + 1, ...(pauseDr ? { pause_decision_record_id: pauseDr } : {}) } });
      const emitted = await ctx.emit(VettingApplicationChecklistReopened, { application_id: app.id, step_kind: merge.newRequiredStep, checklist_version: app.checklistVersion + 1 }, { aggregateId: app.id, subjectPractitionerId: app.practitionerId });
      if (!emitted.ok) return emitted;
      return ok({ completed: false, reopened: true, completionBlocked: null });
    }
    if (merge.inserts.length > 0 && existing.length > 0 && app.status === 'in_progress') {
      await updateApplication(w, app.id, { checklistVersion: app.checklistVersion + 1 });
    }

    if (app.status === 'in_progress' && isApplicantWorkDone(plan.steps)) {
      const done = await completeApplication(ctx, w, { ...app, checklistVersion: merge.inserts.length > 0 && existing.length > 0 ? app.checklistVersion + 1 : app.checklistVersion }, appClock);
      if (!done.ok) return done;
      return ok({ completed: done.value.completed, reopened: false, completionBlocked: done.value.blocked });
    }
    return ok({ completed: false, reopened: false, completionBlocked: null });
  });
}

function mergeKnownRequirements(planned: RequirementRow[], existing: readonly { kind: RequirementRow['kind']; requirement: RequirementRow['requirement']; subjectId: string | null; subjectType: string | null; estimateMinSeconds: number; estimateMaxSeconds: number; isPaid: boolean; payRateMinor: bigint | null; payRateCurrency: string | null }[]): RequirementRow[] {
  const keys = new Set(planned.map((p) => factKey(p.kind, p.subjectId)));
  const extra: RequirementRow[] = existing
    .filter((e) => e.kind !== 'decision' && !keys.has(factKey(e.kind, e.subjectId)))
    .map((e) => ({
      kind: e.kind, requirement: e.requirement, subjectType: (e.subjectType as RequirementRow['subjectType']) ?? null, subjectId: e.subjectId,
      estimateMinSeconds: e.estimateMinSeconds, estimateMaxSeconds: e.estimateMaxSeconds, isPaid: e.isPaid,
      payRate: e.payRateMinor !== null && e.payRateCurrency !== null ? { minor: e.payRateMinor, currency: e.payRateCurrency, unit: 'hour' as const } : null,
    }));
  return [...planned, ...extra];
}

/**
 * MarkApplicationComplete (12 §5.1): `under_review`; first completion starts `SLA-APP-DECIDE`, a reopened checklist
 * resumes the paused clock under the pausing DR. When 26 has not defined the clock yet the application stays
 * `in_progress` (VET-11: no `under_review` application without a running clock) and the reason is returned.
 */
export async function completeApplication(ctx: CommandContext, w: CommandContext['tx'], app: ApplicationRow, def: ClockDefinitionFacts | null): Promise<Result<{ completed: boolean; blocked: string | null }>> {
  let clockId = app.slaClockId;
  let dueAt: string | null = null;
  if (clockId === null) {
    if (def === null) return ok({ completed: false, blocked: 'clock_definition_missing' });
    const target = await readNumberWithVersion(ctx, def.targetParameterKey);
    if (!target.ok) return ok({ completed: false, blocked: 'clock_parameter_missing' });
    const started = await startClock(w, { clockCode: 'SLA-APP-DECIDE', subjectType: 'application', subjectId: app.id, targetValue: target.value.value, parameterVersionRef: target.value.ref, practitionerId: app.practitionerId, actor: ctx.actor });
    clockId = started.clockId;
    dueAt = started.dueAt;
  } else {
    const clock = await applicationClock(w, app);
    if (clock.state === 'paused' && clock.pauseDr !== null) dueAt = await resumeClock(w, clockId, clock.pauseDr, ctx.actor);
  }
  const decisionDueOn = dueAt === null ? app.decisionDueOn : dueAt.slice(0, 10);
  await updateApplication(w, app.id, { status: 'under_review', completedAt: app.completedAt ?? ctx.now, slaClockId: clockId, decisionDueOn });
  await appendEvent(w, { applicationId: app.id, kind: 'completed', occurredAt: ctx.now, facts: decisionDueOn ? { decision_due_on: decisionDueOn } : {} });
  const emitted = await ctx.emit(
    VettingApplicationCompleted,
    { application_id: app.id, panel_id: app.panelId, field_id: app.fieldId, decision_due_on: decisionDueOn ?? utcDate(ctx.now), ...(app.blockedReason ? { blocked_reason: app.blockedReason } : {}) },
    { aggregateId: app.id, subjectPractitionerId: app.practitionerId },
  );
  if (!emitted.ok) return emitted;
  return ok({ completed: true, blocked: null });
}

/**
 * The state of an application's `SLA-APP-DECIDE` clock as this module drove it, and the DR of its open pause.
 * Derived from the application's status and timeline (pause DRs are recorded in the event facts), because
 * `platform.sla_clocks` is not readable by the writer and system roles (reported to 26). Resumes are authorised by
 * the pausing DR ([decided in build], PLT-8 "every pause and resume is a DR").
 */
export async function applicationClock(tx: CommandContext['tx'], app: ApplicationRow): Promise<{ state: 'none' | 'running' | 'paused' | 'stopped'; pauseDr: string | null }> {
  if (app.slaClockId === null) return { state: 'none', pauseDr: null };
  if (app.status === 'decided' || app.status === 'withdrawn') return { state: 'stopped', pauseDr: null };
  const events = await listEvents(tx, app.id);
  const last = [...events].reverse().find((e) => ['information_requested', 'checklist_reopened', 'information_provided', 'completed', 'decision_issued', 'decision_revised'].includes(e.kind));
  const dr = last && (last.kind === 'information_requested' || last.kind === 'checklist_reopened') ? last.facts['pause_decision_record_id'] : undefined;
  if (typeof dr === 'string') return { state: 'paused', pauseDr: dr };
  return { state: 'running', pauseDr: null };
}
