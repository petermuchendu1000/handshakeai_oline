/**
 * Public and system queries (12 §5.2): CheckEligibility (M-13, S-11, E-08, E-01; 11, 13, 14), ListJurisdictionEligibility
 * (M-13), ExportPractitionerData (10 DataExportWorkflow, 34 §9.4, R-125). Eligibility answers come only from
 * `vetting.jurisdiction_eligibility` rows (never a list in code); country names from 26's reference table, or the
 * runtime's region names (`Intl.DisplayNames`) when that table is empty.
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { CheckEligibility, ExportPractitionerData, ListJurisdictionEligibility } from '@pantheons/contracts/vetting';
import { groupForListing, resolveEligibility } from '../domain/eligibility';
import { bumpEligibilityCount, countryNames, currentEligibility } from '../infra/other-repos';
import { sql } from '../infra/rows';

export function regionName(code: string, names: Map<string, string>): string | null {
  const known = names.get(code);
  if (known) return known;
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? null;
  } catch {
    return null;
  }
}

export const checkEligibility = defineQuery(CheckEligibility, {
  handler: async (ctx, input) => {
    const answer = resolveEligibility(await currentEligibility(ctx.tx, input.countryCode), input.countryCode, input.regionCode);
    // D-64: count page checks (no personal data). Only listed countries are counted (the counter's check needs a code).
    if (input.source) await bumpEligibilityCount(ctx.tx, { countryCode: input.countryCode, regionCode: input.regionCode, result: answer.eligibility, source: input.source });
    return ok(answer);
  },
});

export const listJurisdictionEligibility = defineQuery(ListJurisdictionEligibility, {
  handler: async (ctx) => {
    const rows = await currentEligibility(ctx.tx);
    const names = await countryNames(ctx.tx);
    const answers = rows.map((r) => ({ ...resolveEligibility(rows, r.countryCode, r.regionCode), regionCode: r.regionCode, countryName: regionName(r.countryCode, names) }));
    const grouped = groupForListing(answers);
    return ok({
      eligible: grouped.eligible,
      notYet: grouped.not_yet,
      notPossible: grouped.not_possible,
      countries: [...names].map(([code, name]) => ({ code, name })),
    });
  },
});

type Row = Record<string, unknown>;
const json = (rows: readonly Row[]) => rows.map((r) => JSON.parse(JSON.stringify(r, (_, v) => (typeof v === 'bigint' ? v.toString() : v))) as Row);

export const exportPractitionerData = defineQuery(ExportPractitionerData, {
  authorize: (actor) => actor.kind === 'system',
  handler: async (ctx, input) => {
    const s = sql(ctx.tx);
    const p = input.practitionerId;
    const applications = await s<Row[]>`select id, ref, target_type, engagement_id, panel_id, field_id, status, blocked_reason, completed_at, decision_due_on, withdrawn_at, created_at from vetting.applications where practitioner_id = ${p}`;
    const appIds = applications.map((a) => a['id'] as string);
    const steps = await s<Row[]>`select application_id, kind, requirement, status, is_paid, estimate_min_seconds, estimate_max_seconds, done_at, reused_done_at from vetting.application_steps where application_id = any(${s.array(appIds)}::uuid[])`;
    const events = await s<Row[]>`select application_id, kind, step_kind, occurred_at, facts from vetting.application_events where application_id = any(${s.array(appIds)}::uuid[])`;
    const decisions = await s<Row[]>`
      select d.application_id, d.outcome, d.reason_code, d.band_code, d.decided_by_role_label, d.review_route, d.review_deadline_on, d.issued_at, d.decision_record_id,
             (select body from vetting.vetting_texts t where t.sha256 = d.reasoning_sha256) as reasoning,
             (select body from vetting.vetting_texts t where t.sha256 = d.what_would_change_sha256) as what_would_change
        from vetting.vetting_decisions d where d.practitioner_id = ${p}`;
    const attempts = await s<Row[]>`select id, qualification_id, qualification_version_id, attempt_no, status, started_at, submitted_at, result_due_on from vetting.qualification_attempts where practitioner_id = ${p}`;
    const attemptIds = attempts.map((a) => a['id'] as string);
    const grades = await s<Row[]>`select attempt_id, brief_id, status, criterion_bands, recorded_at from vetting.qualification_brief_grades where attempt_id = any(${s.array(attemptIds)}::uuid[])`;
    const results = await s<Row[]>`
      select r.attempt_id, r.outcome, r.band_code, r.threshold_band_code, r.decided_by_role_label, r.cause, r.challenge_deadline_on, r.issued_at,
             (select body from vetting.vetting_texts t where t.sha256 = r.summary_sha256) as summary,
             (select jsonb_agg(jsonb_build_object('criterion', c.criterion_key, 'band', c.band_code, 'reason', (select body from vetting.vetting_texts t where t.sha256 = c.reason_sha256)))
                from vetting.qualification_result_criteria c where c.result_id = r.id) as criteria
        from vetting.qualification_results r where r.practitioner_id = ${p}`;
    const aiSummaries = await s<Row[]>`select application_id, status, model, claims, generated_at from vetting.ai_assist_summaries where application_id = any(${s.array(appIds)}::uuid[])`;
    // Screening: dates and file ids; the files themselves are a separate encrypted part through the decrypting route (R-125).
    const screening = await s<Row[]>`select attempt_id, format, status, scheduled_at, transcript_file_id, recording_file_id, recording_delete_on, recording_deleted_at from vetting.screening_conversations where attempt_id = any(${s.array(attemptIds)}::uuid[])`;
    return ok({ module: 'vetting' as const, parts: { applications: json(applications), steps: json(steps), events: json(events), decisions: json(decisions), attempts: json(attempts), grades: json(grades), results: json(results), aiSummaries: json(aiSummaries), screening: json(screening) } });
  },
});
