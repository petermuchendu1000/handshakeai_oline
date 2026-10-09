/**
 * vetting.StartQualificationAttempt (12 §5.1, §3.3; E-11, E-14 retake). The practitioner starts a paid qualification:
 * the current published version is pinned (Rule Lock, VET-6), counted attempts are below `max_attempts`, the cool-off
 * has passed, no attempt is open, and 18 reports no `new_briefs` restriction. Emits
 * `vetting.qualification_attempt.started`; 15 issues the briefs from `GetQualificationRunSpec`.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { VettingQualificationAttemptStarted } from '@pantheons/contracts/vetting';
import { z } from 'zod';
import { addDaysToInstant, utcDate } from '../domain/dates';
import { checkStartAttempt } from '../domain/qualification';
import { getApplication } from '../infra/applications-repo';
import { currentResults, insertAttempt, listAttempts } from '../infra/attempts-repo';
import { getQualification, getVersion } from '../infra/qualifications-repo';
import { callUpstream, GetStandingStatus } from '../infra/upstream';
import { refreshOpenChecklists } from './qualification-support';
import { errorsOf, isPractitioner, vfail } from './support';

export const StartQualificationAttempt = defineCommand({
  name: 'vetting.StartQualificationAttempt',
  input: z.object({ qualificationId: z.uuid(), applicationId: z.uuid().nullable().default(null), idempotencyKey: z.string().min(8).max(100) }),
  output: z.object({ attemptId: z.uuid(), attemptNo: z.number().int(), resumeBy: z.string() }),
  consequential: false,
  errors: errorsOf('qualificationRetired', 'attemptsExhausted', 'cooloffActive', 'attemptAlreadyOpen', 'restricted', 'notFound', 'dependencyUnavailable'),
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const practitionerId = ctx.actor.practitionerId as string;
    const qual = await getQualification(ctx.tx, input.qualificationId);
    if (!qual) return vfail('notFound');
    if (qual.status !== 'active') return vfail('qualificationRetired');
    const version = qual.currentVersionId ? await getVersion(ctx.tx, qual.currentVersionId) : null;
    if (!version || version.status !== 'published') return vfail('notFound', { reason: 'no_published_version' });
    if (input.applicationId !== null) {
      const app = await getApplication(ctx.tx, input.applicationId);
      if (!app || app.practitionerId !== practitionerId) return vfail('notFound');
    }
    const standing = await callUpstream(ctx.query, ctx.tx, GetStandingStatus, { practitionerId });
    if (!standing.available) return vfail('dependencyUnavailable', { query: 'standing.GetStandingStatus', code: standing.code });
    if (standing.value.activeScopes.some((s) => s === 'new_briefs' || s === 'account')) return vfail('restricted');

    const prior = await listAttempts(ctx.tx, { practitionerId, qualificationId: qual.id });
    const results = await currentResults(ctx.tx, { attemptIds: prior.map((a) => a.id) });
    const check = checkStartAttempt(
      prior.map((a) => {
        const r = results.find((x) => x.attemptId === a.id);
        return { attemptNo: a.attemptNo, status: a.status, countsTowardLimit: a.countsTowardLimit, retakeAvailableOn: r?.retakeAvailableOn ?? null, outcome: r?.outcome ?? null };
      }),
      version.maxAttempts,
      utcDate(ctx.now),
    );
    if (!check.ok) {
      if (check.refusal.reason === 'attempt_already_open') return vfail('attemptAlreadyOpen');
      if (check.refusal.reason === 'attempts_exhausted') return vfail('attemptsExhausted', { maxAttempts: check.refusal.maxAttempts });
      return vfail('cooloffActive', { retakeOn: check.refusal.retakeOn });
    }
    const resumeBy = addDaysToInstant(ctx.now, version.resumeWindowDays);
    const started = await ctx.asWriter('vetting', async (w) => {
      const id = await insertAttempt(w, { practitionerId, versionId: version.id, qualificationId: qual.id, applicationId: input.applicationId, attemptNo: check.attemptNo, startedAt: ctx.now, resumeBy });
      const emitted = await ctx.emit(VettingQualificationAttemptStarted, { attempt_id: id, qualification_version_id: version.id, ...(input.applicationId ? { application_id: input.applicationId } : {}), brief_count: version.briefCount }, { aggregateId: id, subjectPractitionerId: practitionerId });
      return emitted.ok ? ok(id) : emitted;
    });
    if (!started.ok) return started;
    await refreshOpenChecklists(ctx, practitionerId);
    return ok({ attemptId: started.value, attemptNo: check.attemptNo, resumeBy });
  },
});
