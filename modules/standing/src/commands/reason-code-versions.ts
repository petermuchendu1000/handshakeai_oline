/**
 * The reason-code taxonomy (18 §3.7; 35 R-112): `DraftReasonCodeVersion` copies the published codes into a new draft
 * (or starts the first one) and applies the edits; `PublishReasonCodeVersion` publishes it, two-person (`ts_lead` and
 * `legal_approver`), DR `REASON-CODES/publish`, the previous version superseded, `standing.reason_codes.published`.
 * Publish lint: every RESTRICT code names its allowed scopes and in-flight policy; stand-alone-banned pretext codes
 * (quality, fit, calibration drift, irregular activity, performance) are flagged.
 */
import { StandingReasonCodesPublished } from '@pantheons/contracts/standing';
import { defineCommand, fail, hasStaffRole, ok } from '@pantheons/kernel';
import { sqlOf } from '@pantheons/db';
import { z } from 'zod';
import { STANDING_ERRORS } from '../domain/errors';
import { staffCan } from '../infra/staff-repo';
import { isSignedIn } from './authorize';

const PRETEXT_CODES = new Set(['quality', 'fit', 'calibration_drift', 'irregular_activity', 'performance']);

const codeEdit = z.object({
  family: z.string().regex(/^[A-Z][A-Z0-9-]{1,31}$/),
  code: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/),
  practitionerLabelKey: z.string().max(200).nullable().default(null),
  description: z.string().min(1).max(1000),
  requiredEvidenceTypes: z.array(z.string()).default([]),
  minEvidenceCount: z.number().int().min(0).default(0),
  excludedSoleEvidenceSources: z.array(z.string()).default([]),
  standaloneBanned: z.boolean().default(false),
  allowedScopes: z.array(z.enum(['engagement', 'new_briefs', 'referee', 'account'])).default([]),
  defaultCommitments: z.array(z.string().regex(/^C([1-9]|1[0-9]|2[0-2])$/)).default([]),
  inFlightPolicy: z.enum(['finish_and_pay', 'return_and_pay']).nullable().default(null),
  isActive: z.boolean().default(true),
});

export const DraftReasonCodeVersion = defineCommand({
  name: 'standing.DraftReasonCodeVersion',
  consequential: false,
  input: z.object({ changeSummary: z.string().min(10).max(2000), edits: z.array(codeEdit).max(200).default([]) }),
  output: z.object({ versionNo: z.number().int(), codes: z.number().int() }),
  authorize: (actor) => isSignedIn(actor) && (hasStaffRole(actor, 'ts_lead') || hasStaffRole(actor, 'legal_approver')),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'reason_codes:configure'))) return fail({ code: 'STANDING.FORBIDDEN', category: 'forbidden' });
    return ctx.asWriter('standing', async (w) => {
      const sql = sqlOf(w);
      let draft = (await sql<{ id: string; version_no: number }[]>`select id, version_no from standing.reason_code_versions where status = 'draft' order by version_no desc limit 1`)[0];
      if (!draft) {
        const next = (await sql<{ n: number }[]>`select coalesce(max(version_no), 0) + 1 as n from standing.reason_code_versions`)[0]?.n ?? 1;
        draft = (await sql<{ id: string; version_no: number }[]>`insert into standing.reason_code_versions (version_no, status, change_summary) values (${next}, 'draft', ${input.changeSummary}) returning id, version_no`)[0] as { id: string; version_no: number };
        await sql`insert into standing.reason_codes (reason_code_version_id, family, code, practitioner_label_key, description, required_evidence_types, min_evidence_count,
                    excluded_sole_evidence_sources, standalone_banned, allowed_scopes, default_commitments, is_active, in_flight_policy)
                  select ${draft.id}, c.family, c.code, c.practitioner_label_key, c.description, c.required_evidence_types, c.min_evidence_count, c.excluded_sole_evidence_sources,
                         c.standalone_banned, c.allowed_scopes, c.default_commitments, c.is_active, c.in_flight_policy
                    from standing.reason_codes c join standing.reason_code_versions v on v.id = c.reason_code_version_id where v.status = 'published'`;
      } else {
        await sql`update standing.reason_code_versions set change_summary = ${input.changeSummary} where id = ${draft.id}`;
      }
      for (const e of input.edits) {
        await sql`insert into standing.reason_codes (reason_code_version_id, family, code, practitioner_label_key, description, required_evidence_types, min_evidence_count,
                    excluded_sole_evidence_sources, standalone_banned, allowed_scopes, default_commitments, is_active, in_flight_policy)
                  values (${draft.id}, ${e.family}, ${e.code}, ${e.practitionerLabelKey}, ${e.description}, ${e.requiredEvidenceTypes}, ${e.minEvidenceCount},
                    ${e.excludedSoleEvidenceSources}, ${e.standaloneBanned}, ${e.allowedScopes}, ${e.defaultCommitments}, ${e.isActive}, ${e.inFlightPolicy})
                  on conflict (reason_code_version_id, family, code) do update set practitioner_label_key = excluded.practitioner_label_key, description = excluded.description,
                    required_evidence_types = excluded.required_evidence_types, min_evidence_count = excluded.min_evidence_count,
                    excluded_sole_evidence_sources = excluded.excluded_sole_evidence_sources, standalone_banned = excluded.standalone_banned,
                    allowed_scopes = excluded.allowed_scopes, default_commitments = excluded.default_commitments, is_active = excluded.is_active,
                    in_flight_policy = excluded.in_flight_policy`;
      }
      const n = (await sql<{ n: number }[]>`select count(*)::int as n from standing.reason_codes where reason_code_version_id = ${draft.id}`)[0]?.n ?? 0;
      await ctx.recordAudit({ action: 'config_change', objectType: 'reason_code_version', objectId: draft.id, details: { version_no: draft.version_no, edits: input.edits.length } });
      return ok({ versionNo: draft.version_no, codes: n });
    });
  },
});

export const PublishReasonCodeVersion = defineCommand({
  name: 'standing.PublishReasonCodeVersion',
  consequential: true,
  reasonFamily: 'REASON-CODES',
  input: z.object({ versionNo: z.number().int().min(1), secondApproverUserId: z.uuid(), reasoning: z.string().min(1), commandExecutionId: z.uuid() }),
  output: z.object({ versionNo: z.number().int(), decisionRecordId: z.string() }),
  errors: ['STANDING.LINT_FAILED', 'STANDING.SECOND_APPROVER_REQUIRED'],
  authorize: (actor) => isSignedIn(actor) && hasStaffRole(actor, 'ts_lead'),
  handler: async (ctx, input) => {
    if (!(await staffCan(ctx.tx, 'reason_codes:configure'))) return fail({ code: 'STANDING.FORBIDDEN', category: 'forbidden' });
    const sql = sqlOf(ctx.tx);
    const v = (await sql<{ id: string; status: string }[]>`select id, status from standing.reason_code_versions where version_no = ${input.versionNo}`)[0];
    if (!v || v.status !== 'draft') return fail(STANDING_ERRORS.notFound);
    const codes = await sql<{ family: string; code: string; allowed_scopes: string[]; in_flight_policy: string | null; standalone_banned: boolean }[]>`
      select family, code, allowed_scopes, in_flight_policy, standalone_banned from standing.reason_codes where reason_code_version_id = ${v.id} and is_active`;
    const findings = [
      ...codes.filter((c) => c.family === 'RESTRICT' && (c.allowed_scopes.length === 0 || c.in_flight_policy === null)).map((c) => `RESTRICT/${c.code}: allowed scopes and in-flight policy required`),
      ...codes.filter((c) => PRETEXT_CODES.has(c.code) && !c.standalone_banned).map((c) => `${c.family}/${c.code}: must be marked stand-alone banned`),
    ];
    if (findings.length > 0) return fail({ ...STANDING_ERRORS.lintFailed, details: { findings } });
    // Publish first, then record the DR under the version it publishes (the very first version has no earlier
    // published taxonomy to record under). The DR's subject links it to the version; `published_dr_id` stays null
    // because a published version is frozen (18 §2.2 reason_code_versions__freeze). [decided in build]
    return ctx.asWriter('standing', async (w) => {
      const s = sqlOf(w);
      await s`update standing.reason_code_versions set status = 'superseded' where status = 'published'`;
      await s`update standing.reason_code_versions set status = 'published', effective_from = now() where id = ${v.id}`;
      const dr = await ctx.recordDecision({
        action: 'REASON-CODES/publish', reasonCode: 'REASON-CODES/taxonomy_version', reasoning: input.reasoning, subject: { type: 'reason_code_version', id: v.id },
        secondApproverUserId: input.secondApproverUserId, commitments: ['C4'], facts: { version_no: input.versionNo, codes: codes.length }, commandExecutionId: input.commandExecutionId,
      });
      if (!dr.ok) return dr;
      const e = await ctx.emit(StandingReasonCodesPublished, { version_no: input.versionNo }, { aggregateId: v.id });
      if (!e.ok) return e;
      return ok({ versionNo: input.versionNo, decisionRecordId: dr.value.decisionRecordId });
    });
  },
});
