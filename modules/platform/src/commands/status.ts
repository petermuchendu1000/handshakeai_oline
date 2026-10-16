/**
 * Incidents, maintenance windows, tenant security and findings (26 §5.1 "Search, analytics, incidents,
 * security", §3.9–§3.11, §4.12, §4.13).
 *
 * Two rules shape this file. First, every incident and maintenance text is linted: S-07, S-08 and S-12 are
 * public pages, so no personal or tenant data may reach them. Second, `ScheduleMaintenanceWindow` fails closed
 * when the window would overlap a scheduled pay run (C5, D-58): Platform owns the window, Finance owns the pay
 * calendar, and an override is a two-person change with a Decision Record (35 R-148).
 */
import { defineCommand, isSystem, ok, type CommandContext, type Instant, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import { ListPayRuns } from '@pantheons/contracts/pay';
import { PlatformIncidentUpdated, PlatformMaintenanceWindowChanged, SERVICE_COMPONENTS } from '@pantheons/contracts/platform';
import { lintPublicNote } from '../domain/text-lint';
import { numberParameter } from '../infra/parameters';
import {
  allProfileLabOrgIds,
  appendIncidentUpdate,
  findingById,
  incidentById,
  insertAssessment,
  insertBreachAssessment,
  insertFinding,
  insertIncident,
  insertWindow,
  openIncidentOfKind,
  publicIncidentFacts,
  refreshProfileProjection,
  updateFinding,
  updateIncidentStatus,
  updateWindow,
  upsertProfile,
  windowById,
  windowsToSweep,
} from '../infra/status';
import { ROLES, errorsOf, idempotencyKey, isStaffWith, onceForKey, pfail, reasonText } from './_shared';

const component = z.enum(SERVICE_COMPONENTS);
const instantIn = z.iso.datetime({ offset: true });

function lintIncidentText(title: string, whatItMeans: string): { ok: boolean; findings: readonly string[] } {
  const a = lintPublicNote(title, { maxChars: 200 });
  const b = lintPublicNote(whatItMeans, { maxChars: 500 });
  return { ok: a.ok && b.ok, findings: [...a.findings, ...b.findings] };
}

async function emitIncident(ctx: CommandContext, incidentId: string): Promise<Result<void>> {
  const incident = await incidentById(ctx.tx, incidentId);
  if (incident === null) return pfail('notFound', { incidentId });
  const emitted = await ctx.emit(
    PlatformIncidentUpdated,
    {
      incident_id: incident.incidentId,
      ref: incident.ref,
      kind: incident.kind,
      status: incident.status,
      impact: incident.impact,
      affected_components: incident.affectedComponents,
      started_at: incident.startedAt,
      resolved_at: incident.resolvedAt ?? incident.startedAt,
      work_log_credit: incident.workLogCredit,
      affects_tenant_data: incident.affectsTenantData,
      affected_lab_org_ids: incident.affectedLabOrgIds,
    },
    { aggregateId: incident.incidentId },
  );
  if (!emitted.ok) return emitted;
  return ok(undefined);
}

export const DeclareIncident = defineCommand({
  name: 'platform.DeclareIncident',
  input: z.object({
    kind: z.enum(['service', 'pay_run', 'integrity', 'personal_data_breach']).default('service'),
    title: z.string().min(3).max(200),
    status: z.enum(['investigating', 'identified', 'monitoring']).default('investigating'),
    impact: z.enum(['none', 'minor', 'major', 'critical']).default('minor'),
    affectedComponents: z.array(component).min(1),
    whatItMeans: z.string().min(3).max(500),
    workLogCredit: z.boolean().default(false),
    affectsTenantData: z.boolean().default(false),
    affectedLabOrgIds: z.array(z.uuid()).default([]),
    startedAt: instantIn.optional(),
    providerIncidentId: z.string().max(200).nullable().default(null),
    idempotencyKey,
  }),
  output: z.object({ incidentId: z.uuid(), ref: z.string() }),
  consequential: false,
  errors: errorsOf('componentUnknown', 'noteContainsPersonalData', 'conflict'),
  authorize: (actor) => isStaffWith(actor, ROLES.securityAdmin) || isSystem(actor),
  handler: async (ctx, input) => {
    const lint = lintIncidentText(input.title, input.whatItMeans);
    if (!lint.ok) return pfail('noteContainsPersonalData', { findings: lint.findings });
    return ctx.asWriter('platform', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const created = await insertIncident(w, {
          kind: input.kind,
          title: input.title,
          status: input.status,
          impact: input.impact,
          affectedComponents: input.affectedComponents,
          whatItMeans: input.whatItMeans,
          workLogCredit: input.workLogCredit,
          affectsTenantData: input.affectsTenantData,
          affectedLabOrgIds: input.affectedLabOrgIds,
          startedAt: (input.startedAt ?? ctx.now) as Instant,
          resolvedAt: null,
          providerIncidentId: input.providerIncidentId,
        });
        if (!created.ok) return created;
        await appendIncidentUpdate(w, { incidentId: created.value.incidentId, status: input.status, body: input.whatItMeans, providerUpdateId: null, recordedBy: ctx.actor.userId });
        await ctx.recordAudit({
          action: 'create',
          objectType: 'incident',
          objectId: created.value.incidentId,
          objectRef: created.value.ref,
          details: { kind: input.kind, impact: input.impact, components: input.affectedComponents.join(',') },
        });
        const emitted = await emitIncident(ctx, created.value.incidentId);
        if (!emitted.ok) return emitted;
        return ok(created.value);
      }),
    );
  },
});

export const PostIncidentUpdate = defineCommand({
  name: 'platform.PostIncidentUpdate',
  input: z.object({
    incidentId: z.uuid(),
    status: z.enum(['investigating', 'identified', 'monitoring']),
    body: z.string().min(3).max(2000),
    impact: z.enum(['none', 'minor', 'major', 'critical']).optional(),
    providerUpdateId: z.string().max(200).nullable().default(null),
    idempotencyKey,
  }),
  output: z.object({ incidentId: z.uuid(), status: z.string() }),
  consequential: false,
  errors: errorsOf('notFound', 'conflict', 'noteContainsPersonalData'),
  authorize: (actor) => isStaffWith(actor, ROLES.securityAdmin) || isSystem(actor),
  handler: async (ctx, input) => {
    const lint = lintPublicNote(input.body, { maxChars: 2000 });
    if (!lint.ok) return pfail('noteContainsPersonalData', { findings: lint.findings });
    // The precondition read is inside the writer scope: `incidentById` is privileged (see
    // `ALL_INCIDENT_COLUMNS`), and this command's only human actor is a security admin whose base role is
    // `authenticated`, which may not read `lock_version`. Nothing is written before the two checks below.
    return ctx.asWriter('platform', async (w) => {
      const incident = await incidentById(w, input.incidentId);
      if (incident === null) return pfail('notFound', { incidentId: input.incidentId });
      if (incident.status === 'resolved') return pfail('conflict', { status: incident.status });
      return onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const appended = await appendIncidentUpdate(w, { incidentId: input.incidentId, status: input.status, body: input.body, providerUpdateId: input.providerUpdateId, recordedBy: ctx.actor.userId });
        if (!appended.ok) return appended;
        const moved = await updateIncidentStatus(w, { incidentId: input.incidentId, status: input.status, ...(input.impact !== undefined ? { impact: input.impact } : {}), lockVersion: incident.lockVersion });
        if (!moved.ok) return moved;
        const emitted = await emitIncident(ctx, input.incidentId);
        if (!emitted.ok) return emitted;
        return ok({ incidentId: input.incidentId, status: input.status });
      });
    });
  },
});

export const ResolveIncident = defineCommand({
  name: 'platform.ResolveIncident',
  input: z.object({ incidentId: z.uuid(), body: z.string().min(3).max(2000), idempotencyKey }),
  output: z.object({ incidentId: z.uuid() }),
  consequential: false,
  errors: errorsOf('notFound', 'conflict', 'noteContainsPersonalData'),
  authorize: (actor) => isStaffWith(actor, ROLES.securityAdmin) || isSystem(actor),
  handler: async (ctx, input) => {
    const lint = lintPublicNote(input.body, { maxChars: 2000 });
    if (!lint.ok) return pfail('noteContainsPersonalData', { findings: lint.findings });
    // Precondition read inside the writer scope, for the same reason as `PostIncidentUpdate` above.
    return ctx.asWriter('platform', async (w) => {
      const incident = await incidentById(w, input.incidentId);
      if (incident === null) return pfail('notFound', { incidentId: input.incidentId });
      if (incident.status === 'resolved') return ok({ incidentId: input.incidentId });
      return onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const appended = await appendIncidentUpdate(w, { incidentId: input.incidentId, status: 'resolved', body: input.body, providerUpdateId: null, recordedBy: ctx.actor.userId });
        if (!appended.ok) return appended;
        const moved = await updateIncidentStatus(w, { incidentId: input.incidentId, status: 'resolved', resolvedAt: ctx.now, lockVersion: incident.lockVersion });
        if (!moved.ok) return moved;
        await ctx.recordAudit({ action: 'edit', objectType: 'incident', objectId: input.incidentId, objectRef: incident.ref, details: { phase: 'resolved' } });
        const emitted = await emitIncident(ctx, input.incidentId);
        if (!emitted.ok) return emitted;
        return ok({ incidentId: input.incidentId });
      });
    });
  },
});

/** On `pay.pay_run.late` (26 §4.12 item 2, §5.4). Idempotent: one open `pay_run` incident at a time. */
export const OpenPayRunIncident = defineCommand({
  name: 'platform.OpenPayRunIncident',
  // The pay-run reference is deliberately not used in the incident text: S-12 is public, so the incident names
  // the component, never a run, a practitioner or an amount (26 §5.1 "Text lint").
  input: z.object({ payRunId: z.string().min(1), scheduledPayOn: z.string().optional() }),
  output: z.object({ incidentId: z.uuid(), ref: z.string(), created: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx) => {
    const open = await openIncidentOfKind(ctx.tx, 'pay_run', 'pay_runs');
    if (open !== null) return ok({ incidentId: open.incidentId, ref: open.ref, created: false });
    return ctx.asWriter('platform', async (w) => {
      const created = await insertIncident(w, {
        kind: 'pay_run',
        // No pay-run reference, practitioner or amount in public text (C16, §5.1 "Text lint").
        title: 'A pay run has not been sent on time',
        status: 'investigating',
        impact: 'major',
        affectedComponents: ['pay_runs'],
        whatItMeans: 'A scheduled pay run has not been sent. Late-payment compensation applies to pay that is late through our fault.',
        workLogCredit: false,
        affectsTenantData: false,
        affectedLabOrgIds: [],
        startedAt: ctx.now,
        resolvedAt: null,
        providerIncidentId: null,
      });
      if (!created.ok) return created;
      await appendIncidentUpdate(w, { incidentId: created.value.incidentId, status: 'investigating', body: 'We are investigating why a scheduled pay run has not been sent.', providerUpdateId: null, recordedBy: null });
      await ctx.recordAudit({ action: 'create', objectType: 'incident', objectId: created.value.incidentId, objectRef: created.value.ref, details: { kind: 'pay_run', opened_by: 'pay.pay_run.late' } });
      const emitted = await emitIncident(ctx, created.value.incidentId);
      if (!emitted.ok) return emitted;
      return ok({ ...created.value, created: true });
    });
  },
});

/** On `pay.pay_run.sent` (26 §5.4): resolves the auto-opened incident if one is open. */
export const ResolvePayRunIncident = defineCommand({
  name: 'platform.ResolvePayRunIncident',
  input: z.object({ payRunId: z.string().min(1) }),
  output: z.object({ incidentId: z.uuid().nullable() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx) => {
    const open = await openIncidentOfKind(ctx.tx, 'pay_run', 'pay_runs');
    if (open === null) return ok({ incidentId: null });
    return ctx.asWriter('platform', async (w) => {
      await appendIncidentUpdate(w, { incidentId: open.incidentId, status: 'resolved', body: 'The pay run has been sent.', providerUpdateId: null, recordedBy: null });
      const moved = await updateIncidentStatus(w, { incidentId: open.incidentId, status: 'resolved', resolvedAt: ctx.now, lockVersion: open.lockVersion });
      if (!moved.ok) return moved;
      const emitted = await emitIncident(ctx, open.incidentId);
      if (!emitted.ok) return emitted;
      return ok({ incidentId: open.incidentId });
    });
  },
});

/** On `standing.chain.verification_failed` (26 §4.12 item 4a, 35 R-050): a broken DR chain is a P1 incident. */
export const OpenIntegrityIncident = defineCommand({
  name: 'platform.OpenIntegrityIncident',
  input: z.object({ detail: z.string().max(200).optional() }),
  output: z.object({ incidentId: z.uuid(), ref: z.string(), created: z.boolean() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx) => {
    const open = await openIncidentOfKind(ctx.tx, 'integrity', 'public_site');
    if (open !== null) return ok({ incidentId: open.incidentId, ref: open.ref, created: false });
    return ctx.asWriter('platform', async (w) => {
      const created = await insertIncident(w, {
        kind: 'integrity',
        title: 'Decision Record chain verification failed',
        status: 'investigating',
        impact: 'critical',
        affectedComponents: ['public_site'],
        whatItMeans: 'A daily check of the Decision Record chain did not verify. Decisions already recorded are unchanged; we are investigating the check itself.',
        workLogCredit: false,
        affectsTenantData: false,
        affectedLabOrgIds: [],
        startedAt: ctx.now,
        resolvedAt: null,
        providerIncidentId: null,
      });
      if (!created.ok) return created;
      await appendIncidentUpdate(w, { incidentId: created.value.incidentId, status: 'investigating', body: 'We are investigating a failed Decision Record chain verification.', providerUpdateId: null, recordedBy: null });
      await ctx.recordAudit({ action: 'create', objectType: 'incident', objectId: created.value.incidentId, objectRef: created.value.ref, details: { kind: 'integrity', opened_by: 'standing.chain.verification_failed' } });
      const emitted = await emitIncident(ctx, created.value.incidentId);
      if (!emitted.ok) return emitted;
      return ok({ ...created.value, created: true });
    });
  },
});

/**
 * ScheduleMaintenanceWindow (26 §5.1, §3.10, §4.12 item 5). Two hard guards: at least
 * `platform.maintenance_notice_hours` of notice, and no overlap with a scheduled pay run (C5, D-58). The pay
 * calendar is read through 17's own query, never from Platform's tables.
 */
export const ScheduleMaintenanceWindow = defineCommand({
  name: 'platform.ScheduleMaintenanceWindow',
  input: z.object({
    title: z.string().min(3).max(200),
    startsAt: instantIn,
    endsAt: instantIn,
    affectedComponents: z.array(component).default([]),
    affectedHosts: z.array(z.enum(['app', 'labs', 'ops', 'api'])).min(1),
    deadlineShiftSeconds: z.number().int().min(0).max(86_400).default(0),
    providerRef: z.string().max(200).nullable().default(null),
    idempotencyKey,
  }),
  output: z.object({ windowId: z.uuid(), announceFrom: z.string() }),
  consequential: false,
  errors: errorsOf('maintenanceOverlapsPayRun', 'noticeTooShort', 'noteContainsPersonalData', 'valueInvalid'),
  authorize: (actor) => isStaffWith(actor, ROLES.securityAdmin),
  handler: async (ctx, input) => {
    if (Date.parse(input.endsAt) <= Date.parse(input.startsAt)) return pfail('valueInvalid', { reason: 'ends_at_before_starts_at' });
    const lint = lintPublicNote(input.title, { maxChars: 200 });
    if (!lint.ok) return pfail('noteContainsPersonalData', { findings: lint.findings });

    const noticeHours = await numberParameter({ getParameter: ctx.getParameter }, 'platform.maintenance_notice_hours', ctx.now);
    if (!noticeHours.ok) return noticeHours;
    const announceFrom = new Date(Date.parse(input.startsAt) - noticeHours.value * 3_600_000).toISOString() as Instant;
    if (Date.parse(announceFrom) < Date.parse(ctx.now)) {
      return pfail('noticeTooShort', { requiredHours: noticeHours.value, startsAt: input.startsAt });
    }

    // C5: a pay run never falls inside a maintenance window. If 17 has not registered its query the command
    // fails closed on the dependency rather than scheduling a window it cannot check.
    const payRuns = await ctx.query(ListPayRuns, ctx.tx, { limit: 30 });
    if (!payRuns.ok) return pfail('dependencyUnavailable', { query: 'pay.ListPayRuns', error: payRuns.error.code });
    const windowStart = Date.parse(input.startsAt);
    const windowEnd = Date.parse(input.endsAt);
    const payDays = [
      ...payRuns.value.schedule.upcoming.map((c) => c.scheduledPayOn),
      ...payRuns.value.runs.filter((r) => r.status !== 'settled' && r.status !== 'sent').map((r) => r.scheduledPayOn),
    ];
    for (const payOn of payDays) {
      const dayStart = Date.parse(`${String(payOn).slice(0, 10)}T00:00:00.000Z`);
      const dayEnd = dayStart + 86_400_000;
      if (windowStart < dayEnd && windowEnd > dayStart) {
        return pfail('maintenanceOverlapsPayRun', { payOn });
      }
    }

    return ctx.asWriter('platform', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const created = await insertWindow(w, {
          title: input.title,
          startsAt: input.startsAt as Instant,
          endsAt: input.endsAt as Instant,
          affectedComponents: input.affectedComponents,
          affectedHosts: input.affectedHosts,
          announceFrom,
          deadlineShiftSeconds: input.deadlineShiftSeconds,
          providerRef: input.providerRef,
        });
        if (!created.ok) return created;
        await ctx.recordAudit({ action: 'create', objectType: 'maintenance_window', objectId: created.value.windowId, details: { starts_at: input.startsAt, ends_at: input.endsAt, hosts: input.affectedHosts.join(',') } });
        const emitted = await ctx.emit(
          PlatformMaintenanceWindowChanged,
          {
            window_id: created.value.windowId,
            status: 'scheduled',
            starts_at: input.startsAt,
            ends_at: input.endsAt,
            expected_end_at: input.endsAt,
            affected_hosts: input.affectedHosts,
            affected_components: input.affectedComponents,
            deadline_shift_seconds: input.deadlineShiftSeconds,
          },
          { aggregateId: created.value.windowId },
        );
        if (!emitted.ok) return emitted;
        return ok({ windowId: created.value.windowId, announceFrom });
      }),
    );
  },
});

async function emitWindow(ctx: CommandContext, windowId: string): Promise<Result<void>> {
  const w = await windowById(ctx.tx, windowId);
  if (w === null) return pfail('notFound', { windowId });
  const emitted = await ctx.emit(
    PlatformMaintenanceWindowChanged,
    {
      window_id: w.windowId,
      status: w.status,
      starts_at: w.startsAt,
      ends_at: w.endsAt,
      expected_end_at: w.expectedEndAt,
      affected_hosts: w.affectedHosts,
      affected_components: w.affectedComponents,
      deadline_shift_seconds: w.deadlineShiftSeconds,
    },
    { aggregateId: w.windowId },
  );
  if (!emitted.ok) return emitted;
  return ok(undefined);
}

export const ExtendMaintenanceWindow = defineCommand({
  name: 'platform.ExtendMaintenanceWindow',
  input: z.object({ windowId: z.uuid(), expectedEndAt: instantIn, reason: reasonText }),
  output: z.object({ windowId: z.uuid(), expectedEndAt: z.string() }),
  consequential: false,
  errors: errorsOf('notFound', 'conflict', 'valueInvalid'),
  authorize: (actor) => isStaffWith(actor, ROLES.securityAdmin) || isSystem(actor),
  handler: async (ctx, input) =>
    // Precondition read inside the writer scope: `windowById` reads `lock_version`, which 26 §6.2 withholds from
    // `authenticated` — and a security admin's base role IS `authenticated` (see `WINDOW_COLUMNS_WITH_LOCK`).
    ctx.asWriter('platform', async (w) => {
      const window = await windowById(w, input.windowId);
      if (window === null) return pfail('notFound', { windowId: input.windowId });
      if (window.status === 'completed' || window.status === 'cancelled') return pfail('conflict', { status: window.status });
      if (Date.parse(input.expectedEndAt) <= Date.parse(window.expectedEndAt)) return pfail('valueInvalid', { reason: 'not_later' });
      const moved = await updateWindow(w, { windowId: input.windowId, status: 'overrunning', expectedEndAt: input.expectedEndAt as Instant, lockVersion: window.lockVersion });
      if (!moved.ok) return moved;
      await ctx.recordAudit({ action: 'edit', objectType: 'maintenance_window', objectId: input.windowId, details: { phase: 'extended', expected_end_at: input.expectedEndAt, reason: input.reason } });
      const emitted = await emitWindow(ctx, input.windowId);
      if (!emitted.ok) return emitted;
      return ok({ windowId: input.windowId, expectedEndAt: input.expectedEndAt });
    }),
});

export const CancelMaintenanceWindow = defineCommand({
  name: 'platform.CancelMaintenanceWindow',
  input: z.object({ windowId: z.uuid(), reason: reasonText }),
  output: z.object({ windowId: z.uuid() }),
  consequential: false,
  errors: errorsOf('notFound', 'conflict'),
  authorize: (actor) => isStaffWith(actor, ROLES.securityAdmin),
  handler: async (ctx, input) =>
    // Precondition read inside the writer scope, as `ExtendMaintenanceWindow` above.
    ctx.asWriter('platform', async (w) => {
      const window = await windowById(w, input.windowId);
      if (window === null) return pfail('notFound', { windowId: input.windowId });
      if (window.status !== 'scheduled') return pfail('conflict', { status: window.status });
      const moved = await updateWindow(w, { windowId: input.windowId, status: 'cancelled', cancelledReason: input.reason, lockVersion: window.lockVersion });
      if (!moved.ok) return moved;
      await ctx.recordAudit({ action: 'edit', objectType: 'maintenance_window', objectId: input.windowId, details: { phase: 'cancelled', reason: input.reason } });
      const emitted = await emitWindow(ctx, input.windowId);
      if (!emitted.ok) return emitted;
      return ok({ windowId: input.windowId });
    }),
});

export const StartMaintenanceWindow = defineCommand({
  name: 'platform.StartMaintenanceWindow',
  input: z.object({ windowId: z.uuid() }),
  output: z.object({ windowId: z.uuid(), status: z.string() }),
  consequential: false,
  errors: errorsOf('notFound', 'conflict'),
  authorize: (actor) => isStaffWith(actor, ROLES.securityAdmin) || isSystem(actor),
  handler: async (ctx, input) =>
    // Precondition read inside the writer scope, as `ExtendMaintenanceWindow` above.
    ctx.asWriter('platform', async (w) => {
      const window = await windowById(w, input.windowId);
      if (window === null) return pfail('notFound', { windowId: input.windowId });
      if (window.status !== 'scheduled') return pfail('conflict', { status: window.status });
      const moved = await updateWindow(w, { windowId: input.windowId, status: 'in_progress', lockVersion: window.lockVersion });
      if (!moved.ok) return moved;
      const emitted = await emitWindow(ctx, input.windowId);
      if (!emitted.ok) return emitted;
      return ok({ windowId: input.windowId, status: 'in_progress' });
    }),
});

export const CompleteMaintenanceWindow = defineCommand({
  name: 'platform.CompleteMaintenanceWindow',
  input: z.object({ windowId: z.uuid() }),
  output: z.object({ windowId: z.uuid(), status: z.string() }),
  consequential: false,
  errors: errorsOf('notFound', 'conflict'),
  authorize: (actor) => isStaffWith(actor, ROLES.securityAdmin) || isSystem(actor),
  handler: async (ctx, input) =>
    // Precondition read inside the writer scope, as `ExtendMaintenanceWindow` above.
    ctx.asWriter('platform', async (w) => {
      const window = await windowById(w, input.windowId);
      if (window === null) return pfail('notFound', { windowId: input.windowId });
      if (window.status !== 'in_progress' && window.status !== 'overrunning') return pfail('conflict', { status: window.status });
      const moved = await updateWindow(w, { windowId: input.windowId, status: 'completed', lockVersion: window.lockVersion });
      if (!moved.ok) return moved;
      const emitted = await emitWindow(ctx, input.windowId);
      if (!emitted.ok) return emitted;
      return ok({ windowId: input.windowId, status: 'completed' });
    }),
});

/** `platform.sweep_maintenance` (26 §7): starts due windows, marks overruns, completes ended ones. */
export const SweepMaintenance = defineCommand({
  name: 'platform.SweepMaintenance',
  input: z.object({}),
  output: z.object({ started: z.number().int(), overrunning: z.number().int(), completed: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor, 'platform.sweep_maintenance'),
  handler: async (ctx) => {
    const due = await windowsToSweep(ctx.tx);
    let started = 0;
    let overrunning = 0;
    let completed = 0;
    for (const w of due) {
      const next = w.action === 'start' ? 'in_progress' : w.action === 'overrun' ? 'overrunning' : 'completed';
      const moved = await ctx.asWriter('platform', (writer) => updateWindow(writer, { windowId: w.windowId, status: next, lockVersion: w.lockVersion }));
      if (!moved.ok) continue;
      if (next === 'in_progress') started += 1;
      else if (next === 'overrunning') overrunning += 1;
      else completed += 1;
      const emitted = await emitWindow(ctx, w.windowId);
      if (!emitted.ok) return emitted;
    }
    return ok({ started, overrunning, completed });
  },
});

export const SetTenantSecurityProfile = defineCommand({
  name: 'platform.SetTenantSecurityProfile',
  input: z.object({
    labOrgId: z.uuid(),
    dataRegion: z.string().min(2).max(60),
    storageRegion: z.string().min(2).max(60),
    securityContactStaffMemberId: z.uuid().nullable().default(null),
    lastSecurityReviewOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
    idempotencyKey,
  }),
  output: z.object({ labOrgId: z.uuid() }),
  consequential: false,
  authorize: (actor) => isStaffWith(actor, ROLES.securityAdmin),
  handler: async (ctx, input) =>
    ctx.asWriter('platform', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const upserted = await upsertProfile(w, input);
        if (!upserted.ok) return upserted;
        const refreshed = await refreshProfileProjection(w, input.labOrgId);
        if (!refreshed.ok) return refreshed;
        // C16: a staff change to a tenant's security facts is visible to that tenant in L-19.
        await ctx.recordAudit({
          action: 'config_change',
          objectType: 'tenant_security_profile',
          objectId: null,
          labOrgId: input.labOrgId,
          clientVisibility: 'visible',
          purposeCode: 'security_review',
          details: { data_region: input.dataRegion, storage_region: input.storageRegion },
        });
        return ok({ labOrgId: input.labOrgId });
      }),
    ),
});

/** The §5.4 projection handler: one tenant, or every tenant on the nightly run. */
export const RefreshTenantSecurityProfile = defineCommand({
  name: 'platform.RefreshTenantSecurityProfile',
  input: z.object({ labOrgId: z.uuid().nullable().default(null) }),
  output: z.object({ refreshedCount: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSystem(actor),
  handler: async (ctx, input) => {
    const ids = input.labOrgId === null ? await allProfileLabOrgIds(ctx.tx) : [input.labOrgId];
    let refreshedCount = 0;
    for (const id of ids) {
      const refreshed = await ctx.asWriter('platform', (w) => refreshProfileProjection(w, id));
      if (refreshed.ok) refreshedCount += 1;
    }
    return ok({ refreshedCount });
  },
});

export const RecordSecurityAssessment = defineCommand({
  name: 'platform.RecordSecurityAssessment',
  input: z.object({
    kind: z.enum(['pen_test', 'soc2_readiness', 'vulnerability_scan', 'dependency_audit']),
    performedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    performedBy: z.string().min(2).max(200),
    scope: z.string().min(3).max(1000),
    summaryFileId: z.uuid().nullable().default(null),
    status: z.enum(['planned', 'completed']).default('planned'),
    idempotencyKey,
  }),
  output: z.object({ assessmentId: z.uuid() }),
  consequential: false,
  authorize: (actor) => isStaffWith(actor, ROLES.securityAdmin),
  handler: async (ctx, input) =>
    ctx.asWriter('platform', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const created = await insertAssessment(w, input);
        if (!created.ok) return created;
        await ctx.recordAudit({ action: 'create', objectType: 'security_assessment', objectId: created.value.assessmentId, details: { kind: input.kind, performed_on: input.performedOn } });
        return ok(created.value);
      }),
    ),
});

export const RecordSecurityFinding = defineCommand({
  name: 'platform.RecordSecurityFinding',
  input: z.object({
    assessmentId: z.uuid().nullable().default(null),
    source: z.enum(['pen_test', 'dependency_alert', 'responsible_disclosure', 'internal']),
    severity: z.enum(['critical', 'high', 'medium', 'low']),
    title: z.string().min(3).max(200),
    affectedScope: z.enum(['all_tenants', 'listed', 'none']).default('none'),
    affectedLabOrgIds: z.array(z.uuid()).default([]),
    discoveredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    idempotencyKey,
  }),
  output: z.object({ findingId: z.uuid(), dueOn: z.string() }),
  consequential: false,
  errors: errorsOf('noteContainsPersonalData', 'parameterMissing'),
  authorize: (actor) => isStaffWith(actor, ROLES.securityAdmin),
  handler: async (ctx, input) => {
    const lint = lintPublicNote(input.title, { maxChars: 200 });
    if (!lint.ok) return pfail('noteContainsPersonalData', { findings: lint.findings });
    const days = await numberParameter({ getParameter: ctx.getParameter }, `platform.vuln_fix_days_${input.severity}`, ctx.now);
    if (!days.ok) return days;
    const dueOn = new Date(Date.parse(`${input.discoveredOn}T00:00:00.000Z`) + days.value * 86_400_000).toISOString().slice(0, 10);
    return ctx.asWriter('platform', (w) =>
      onceForKey(ctx, w, input.idempotencyKey, input, async () => {
        const created = await insertFinding(w, { ...input, dueOn });
        if (!created.ok) return created;
        await ctx.recordAudit({ action: 'create', objectType: 'security_finding', objectId: created.value.findingId, details: { severity: input.severity, source: input.source, due_on: dueOn } });
        for (const labOrgId of input.affectedLabOrgIds) {
          const refreshed = await refreshProfileProjection(w, labOrgId);
          if (!refreshed.ok) return refreshed;
        }
        return ok({ findingId: created.value.findingId, dueOn });
      }),
    );
  },
});

export const UpdateSecurityFinding = defineCommand({
  name: 'platform.UpdateSecurityFinding',
  input: z.object({
    findingId: z.uuid(),
    status: z.enum(['open', 'mitigated', 'resolved']),
    resolvedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
    reason: reasonText,
  }),
  output: z.object({ findingId: z.uuid(), status: z.string() }),
  consequential: false,
  errors: errorsOf('notFound', 'conflict'),
  authorize: (actor) => isStaffWith(actor, ROLES.securityAdmin),
  handler: async (ctx, input) => {
    const finding = await findingById(ctx.tx, input.findingId);
    if (finding === null) return pfail('notFound', { findingId: input.findingId });
    if (finding.status === 'accepted') return pfail('conflict', { status: finding.status });
    return ctx.asWriter('platform', async (w) => {
      const moved = await updateFinding(w, { findingId: input.findingId, status: input.status, resolvedOn: input.resolvedOn, acceptedDecisionRecordId: null, lockVersion: finding.lockVersion });
      if (!moved.ok) return moved;
      await ctx.recordAudit({ action: 'edit', objectType: 'security_finding', objectId: input.findingId, details: { status: input.status, reason: input.reason } });
      return ok({ findingId: input.findingId, status: input.status });
    });
  },
});

/** AcceptSecurityRisk (26 §5.1, §3.11): never for a `critical` finding, and always two people with a DR. */
export const AcceptSecurityRisk = defineCommand({
  name: 'platform.AcceptSecurityRisk',
  input: z.object({
    findingId: z.uuid(),
    secondApproverUserId: z.uuid(),
    // `FAMILY/code` is the only shape `standing.record_decision` resolves (it splits on '/'); the bare
    // default this carried resolved to an empty code and failed `STANDING.REASON_CODE_NOT_CURRENT`.
    reasonCode: z.string().regex(/^ACCESS\/[a-z][a-z0-9_]{1,55}$/).default('ACCESS/risk_accepted'),
    justification: reasonText,
  }),
  output: z.object({ findingId: z.uuid(), decisionRecordId: z.string() }),
  consequential: true,
  reasonFamily: 'ACCESS',
  errors: errorsOf('cannotAcceptCritical', 'twoPersonRequired', 'notFound', 'conflict'),
  authorize: (actor) => isStaffWith(actor, ROLES.securityAdmin),
  handler: async (ctx, input) => {
    const finding = await findingById(ctx.tx, input.findingId);
    if (finding === null) return pfail('notFound', { findingId: input.findingId });
    if (finding.severity === 'critical') return pfail('cannotAcceptCritical', { findingId: input.findingId });
    if (input.secondApproverUserId === ctx.actor.userId) return pfail('twoPersonRequired', { reason: 'approver_equals_acceptor' });
    const dr = await ctx.recordDecision({
      action: 'ACCESS/risk_accepted',
      reasonCode: input.reasonCode,
      reasoning: input.justification,
      subject: { type: 'security_finding', id: input.findingId },
      commitments: [],
      secondApproverUserId: input.secondApproverUserId,
    });
    if (!dr.ok) return dr;
    return ctx.asWriter('platform', async (w) => {
      const moved = await updateFinding(w, { findingId: input.findingId, status: 'accepted', resolvedOn: null, acceptedDecisionRecordId: dr.value.decisionRecordId, lockVersion: finding.lockVersion });
      if (!moved.ok) return moved;
      await ctx.recordAudit({ action: 'edit', objectType: 'security_finding', objectId: input.findingId, decisionRecordId: dr.value.decisionRecordId, details: { status: 'accepted', severity: finding.severity } });
      return ok({ findingId: input.findingId, decisionRecordId: dr.value.decisionRecordId });
    });
  },
});

/** RecordBreachAssessment (26 §5.1, §4.13 item 5, ADR-0019, 35 R-131). Append-only; two people; DR [BREACH]. */
export const RecordBreachAssessment = defineCommand({
  name: 'platform.RecordBreachAssessment',
  input: z.object({
    incidentId: z.uuid(),
    supersedesAssessmentId: z.uuid().nullable().default(null),
    detectedAt: instantIn,
    riskLevel: z.enum(['unlikely', 'risk', 'high_risk']),
    regimes: z.array(z.string().min(2).max(40)).min(1).max(12),
    categoriesAffected: z.array(z.string().regex(/^[a-z][a-z0-9_]{2,60}$/)).default([]),
    affectedPractitionerCount: z.number().int().min(0).default(0),
    affectedLabOrgIds: z.array(z.uuid()).default([]),
    notifyAuthority: z.boolean(),
    notifySubjects: z.boolean(),
    approvedByStaffMemberId: z.uuid(),
    // `FAMILY/code` is the only shape `standing.record_decision` resolves (it splits on '/'); the bare
    // default this carried resolved to an empty code and failed `STANDING.REASON_CODE_NOT_CURRENT`.
    reasonCode: z.string().regex(/^BREACH\/[a-z][a-z0-9_]{1,55}$/).default('BREACH/breach_assessed'),
    justification: reasonText,
  }),
  output: z.object({ assessmentId: z.uuid(), decisionRecordId: z.string() }),
  consequential: true,
  reasonFamily: 'BREACH',
  errors: errorsOf('twoPersonRequired', 'notFound', 'conflict'),
  authorize: (actor) => isStaffWith(actor, ROLES.securityAdmin),
  handler: async (ctx, input) => {
    // `publicIncidentFacts`, not `incidentById`: this precondition must refuse BEFORE `recordDecision` writes a
    // Decision Record, so it cannot wait for the writer scope — and `incidentById` reads columns 26 §6.2
    // withholds from `authenticated`, which is a security admin's base role. `kind` is a public column.
    const incident = await publicIncidentFacts(ctx.tx, input.incidentId);
    if (incident === null) return pfail('notFound', { incidentId: input.incidentId });
    if (incident.kind !== 'personal_data_breach') return pfail('conflict', { kind: incident.kind });
    if (input.approvedByStaffMemberId === ctx.actor.userId) return pfail('twoPersonRequired', { reason: 'approver_equals_assessor' });
    const dr = await ctx.recordDecision({
      action: 'BREACH/assess',
      reasonCode: input.reasonCode,
      reasoning: input.justification,
      subject: { type: 'incident', id: input.incidentId },
      commitments: ['C15', 'C16'],
      secondApproverUserId: input.approvedByStaffMemberId,
    });
    if (!dr.ok) return dr;
    return ctx.asWriter('platform', async (w) => {
      const created = await insertBreachAssessment(w, {
        incidentId: input.incidentId,
        supersedesAssessmentId: input.supersedesAssessmentId,
        detectedAt: input.detectedAt as Instant,
        riskLevel: input.riskLevel,
        regimes: input.regimes,
        categoriesAffected: input.categoriesAffected,
        affectedPractitionerCount: input.affectedPractitionerCount,
        affectedLabOrgIds: input.affectedLabOrgIds,
        notifyAuthority: input.notifyAuthority,
        notifySubjects: input.notifySubjects,
        rationaleCode: input.reasonCode,
        decisionRecordId: dr.value.decisionRecordId,
        assessedByStaffMemberId: ctx.actor.userId as string,
        approvedByStaffMemberId: input.approvedByStaffMemberId,
      });
      if (!created.ok) return created;
      await ctx.recordAudit({
        action: 'create',
        objectType: 'breach_assessment',
        objectId: created.value.assessmentId,
        decisionRecordId: dr.value.decisionRecordId,
        details: { incident_id: input.incidentId, risk_level: input.riskLevel, notify_authority: input.notifyAuthority, notify_subjects: input.notifySubjects },
      });
      return ok({ assessmentId: created.value.assessmentId, decisionRecordId: dr.value.decisionRecordId });
    });
  },
});
