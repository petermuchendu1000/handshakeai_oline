/**
 * The Decision Recorder module 10's integration tests see, built to be **no easier to satisfy than the real
 * one** (18's `createDecisionRecorder` plus `standing.record_decision`).
 *
 * A module's tests may not import another module's package (37 §13), so IAM cannot use 18's recorder. The
 * previous fake answered a bare `crypto.randomUUID()` and accepted every input, and that one difference hid a
 * live defect: a typed `dcr_…` went into a uuid column untranslated in production while the suite was green.
 * The fake answers the canonical typed id now — and this file closes the other half of the same hole, which is
 * that it accepted inputs the real recorder refuses.
 *
 * It enforces, in app code, what 18 enforces in app code:
 *   · `recordDecisionInputSchema` (the kernel's);
 *   · the banned-word lint of the reasoning, with 18's own audience rules.
 *
 * And `assertDecisionsWouldBeAccepted` then replays every recorded input against the **live catalogues** —
 * `standing.decision_action_types`, `standing.reason_codes`, `standing.decision_subject_types` — which is what
 * `standing.record_decision` checks in SQL. `withRollback` in `fixtures.ts` runs it after every test body, so a
 * command that records something 18 would refuse fails the suite here rather than in production.
 */
import { lintBannedWords } from '@pantheons/lexicon';
import { fail, formatTypedId, ok, recordDecisionInputSchema, reasonFamilyOf, type DecisionRecorder, type RecordDecisionInput } from '@pantheons/kernel';

/** 18's rule: these families reach the Standing pages, so the stricter "final" wording list applies. */
const STANDING_FAMILIES: ReadonlySet<string> = new Set(['RESTRICT', 'REVIEW', 'PROTECT', 'FRAUD', 'ENG-END', 'PAY-HOLD', 'CLOCK']);

export interface RecordedDecisionInput {
  readonly input: RecordDecisionInput;
  readonly decisionRecordId: string;
}

const recorded: RecordedDecisionInput[] = [];

export function recordedDecisions(): readonly RecordedDecisionInput[] {
  return recorded;
}

export function clearRecordedDecisions(): void {
  recorded.length = 0;
}

/**
 * The recorder itself. It answers the canonical **typed** id, exactly as `createDecisionRecorder` does, so a
 * command that forgets `toUuid` at its boundary fails here the way it fails in production.
 */
export const decisions: DecisionRecorder = {
  recordDecision: async (raw) => {
    const parsed = recordDecisionInputSchema.safeParse(raw);
    if (!parsed.success) {
      return fail({ code: 'STANDING.INPUT_INVALID', category: 'validation', details: { issues: parsed.error.issues.map((i) => i.path.join('.')) } });
    }
    const input = parsed.data as RecordDecisionInput;
    const findings = lintBannedWords(input.reasoning, {
      audience: input.snapshot !== undefined ? 'practitioner' : 'staff',
      standing: STANDING_FAMILIES.has(reasonFamilyOf(input.action)),
    });
    if (findings.length > 0) {
      return fail({ code: 'STANDING.BANNED_WORDS', category: 'validation', details: { terms: [...new Set(findings.map((f) => f.termId))] } });
    }
    const decisionRecordId = formatTypedId('dcr', crypto.randomUUID());
    recorded.push({ input, decisionRecordId });
    return ok({ decisionRecordId, ref: `DR-2026-10-11-${String(recorded.length).padStart(6, '0')}` });
  },
};

interface ActionTypeRow {
  action: string;
  allowed_families: string[];
  allowed_actor_kinds: string[];
  requires_second_approver: boolean;
  min_reasoning_chars: number;
  default_commitments: string[];
}

type Sql = (role: string, text: string, params?: readonly unknown[]) => Promise<Record<string, unknown>[]>;

/**
 * Replays what `standing.record_decision` checks in SQL. Anything it would refuse is thrown with the code 18
 * would answer, so the failure names the rule rather than "a test broke".
 */
export async function assertDecisionsWouldBeAccepted(sql: Sql, actorKind: string): Promise<void> {
  if (recorded.length === 0) return;
  const problems: string[] = [];
  for (const { input } of recorded) {
    const actions = (await sql(
      'app_system',
      `select action, allowed_families, allowed_actor_kinds, requires_second_approver, min_reasoning_chars, default_commitments
         from standing.decision_action_types where action = $1`,
      [input.action],
    )) as unknown as ActionTypeRow[];
    const action = actions[0];
    if (action === undefined) {
      problems.push(`STANDING.UNKNOWN_ACTION: ${input.action} is not in standing.decision_action_types`);
      continue;
    }
    const subjectTypes = await sql('app_system', 'select code from standing.decision_subject_types where code = $1', [input.subject.type]);
    if (subjectTypes.length === 0) {
      problems.push(`fk_decision_records__subject_type: subject type "${input.subject.type}" (${input.action}) is not in standing.decision_subject_types`);
    }
    const codes = (await sql(
      'app_system',
      'select family, is_active, default_commitments from standing.reason_codes where code = $1 and family = any ($2)',
      [input.reasonCode, action.allowed_families],
    )) as unknown as { family: string; is_active: boolean; default_commitments: string[] }[];
    const code = codes[0];
    if (code === undefined || !code.is_active) {
      problems.push(`STANDING.REASON_CODE_NOT_CURRENT: "${input.reasonCode}" is not an active reason code of ${action.allowed_families.join('/')} (${input.action})`);
    }
    if (input.reasoning.trim().length < action.min_reasoning_chars) {
      problems.push(`STANDING.REASONING_TOO_SHORT: ${input.action} needs ${action.min_reasoning_chars} characters, got ${input.reasoning.trim().length}`);
    }
    if (!action.allowed_actor_kinds.includes(actorKind)) {
      problems.push(`STANDING.ACTOR_KIND_NOT_ALLOWED: ${actorKind} may not record ${input.action}`);
    }
    if (action.requires_second_approver && (input.secondApproverUserId ?? null) === null) {
      problems.push(`STANDING.SECOND_APPROVER_REQUIRED: ${input.action}`);
    }
    const required = new Set([...action.default_commitments, ...(code?.default_commitments ?? [])]);
    const given = new Set(input.commitments ?? []);
    const removed = [...required].filter((c) => !given.has(c));
    if (removed.length > 0) {
      problems.push(`STANDING.COMMITMENTS_REMOVED: ${input.action} must carry ${[...required].sort().join(',')}, got ${[...given].sort().join(',') || 'none'}`);
    }
  }
  if (problems.length > 0) {
    throw new Error(`The Decision Records this test wrote would be refused by standing.record_decision:\n  - ${problems.join('\n  - ')}`);
  }
}
