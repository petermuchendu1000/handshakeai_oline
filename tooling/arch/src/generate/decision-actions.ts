/**
 * Decision Record ACTIONS as data, for check 12: what the modules record against what the ledger accepts.
 *
 * `standing.decision_action_types` is the catalogue `standing.RecordDecision` validates `action` against; an action
 * it does not hold is `STANDING.UNKNOWN_ACTION`, and since no consequential command may write without its Decision
 * Record, such a command cannot succeed at all. That failure arrives at run time, inside a subscriber or a job,
 * as an error code naming neither the action nor the catalogue — which is how 22 uncatalogued actions went
 * unnoticed, among them the whole identity-verification decision path, 14's placement lifecycle and the
 * engagement wind-down.
 *
 * Both sides are read straight from the repository, so the check runs in `verify` with no database. Measured
 * against a database built from all 141 migrations: the reader below finds exactly the 148 rows the table holds,
 * with no drift in either direction.
 *
 * The sibling of `subject-types.ts` (check 9), which does the same for `standing.decision_subject_types`.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { MODULES, REPO_ROOT } from '../docs.js';

const MIGRATIONS = join(REPO_ROOT, 'supabase/migrations');
/** `action: 'FAMILY/verb'`, the only shape `recordDecision` accepts (18 §2.2). */
const ACTION_LITERAL = /action:\s*'([A-Z][A-Z0-9-]*\/[a-z0-9_]+)'/g;
/** One catalogue row: the first column of a `values` tuple, however the rest of the row wraps. */
const CATALOGUE_ROW = /^\s*\('([A-Z][A-Z0-9-]*\/[a-z0-9_]+)'\s*,/gm;

/**
 * Every `action` the migrations insert into `standing.decision_action_types`. Thirteen migrations seed it.
 *
 * The whole file is scanned, not the statement: slicing from the `insert` to the next `;` dropped five of
 * quality's rows, because the row comments carry section references like `(16 §4.2, §4.3; C10)` and the first
 * semicolon in one of those ended the slice. The `FAMILY/verb` row pattern is unambiguous across the migration
 * set — the reason-code tables beside these inserts use lowercase single-word keys — so the file-level guard is
 * enough. Measured: 148 actions, exactly the rows the table holds after all 141 migrations.
 */
export function registeredDecisionActions(): Set<string> {
  const out = new Set<string>();
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql'))) {
    const sql = readFileSync(join(MIGRATIONS, file), 'utf8');
    if (!sql.includes('insert into standing.decision_action_types')) continue;
    for (const m of sql.matchAll(CATALOGUE_ROW)) out.add(m[1] as string);
  }
  return out;
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (entry.endsWith('.ts')) out.push(path);
  }
  return out;
}

/** Every `action: 'FAMILY/verb'` literal a module's source records, by module schema. */
/**
 * `action:` followed by a CHOICE between literals rather than one literal — a ternary, usually on an outcome.
 * `ACTION_LITERAL` needs the quote to follow `action:` directly, so it saw none of these:
 * `work.DecideTimeCorrection` picks between `'TIME-CORR/accept'` and `'TIME-CORR/reject'` and neither was
 * reported, though neither is in the catalogue. Every literal up to the end of the expression is taken, which
 * over-reports only if a non-action `FAMILY/verb` string sits in the same expression — and a wrongly reported
 * action is a visible warning, where a missed one is a command that cannot write.
 */
const ACTION_CHOICE = /\baction:\s*(?!')([^,\n]*?'[A-Z][A-Z0-9-]*\/[a-z0-9_]+'[^,\n]*)/g;
const FAMILY_VERB = /'([A-Z][A-Z0-9-]*\/[a-z0-9_]+)'/g;

export function usedDecisionActions(): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const m of MODULES) {
    const dir = join(REPO_ROOT, `modules/${m.schema}/src`);
    const found = new Set<string>();
    for (const file of sourceFiles(dir)) {
      const src = readFileSync(file, 'utf8');
      for (const hit of src.matchAll(ACTION_LITERAL)) found.add(hit[1] as string);
      for (const choice of src.matchAll(ACTION_CHOICE)) {
        for (const lit of (choice[1] ?? '').matchAll(FAMILY_VERB)) found.add(lit[1] as string);
      }
    }
    if (found.size > 0) out.set(m.schema, found);
  }
  return out;
}

/** An action whose verb is built at run time, so no static check can say whether the catalogue holds it. */
export interface TemplatedAction {
  readonly module: string;
  readonly file: string;
  readonly line: number;
  /** The family prefix the template fixes, e.g. `ENG-END` from `` `ENG-END/${reason}` ``, or null. */
  readonly family: string | null;
  readonly expression: string;
}

/**
 * An action composed at run time rather than written out: `` action: `ENG-END/${input.reasonCode}` `` or
 * `action: d.reasonCode`.
 *
 * These are REPORTED, not passed over. `ACTION_LITERAL` cannot see them, and that blind spot cost real coverage:
 * 14's five per-notice ending actions (`ENG-END/quality`, `/client_scope_reduced`, `/client_paused`,
 * `/engagement_complete`, `/practitioner_request`) are all built this way, were absent from the catalogue, and
 * appeared on no backlog — so no ending notice could be issued at all while check 12 reported module 14 clean.
 * `ENG-END/quality` is 14's one C4 adverse action, and its evidence minimum, review route and snapshot are a
 * policy decision, which is why they are named here for their owner rather than guessed at.
 *
 * Same principle as check 11's unreadable payload reads: a gate that silently skips what it cannot read reports
 * a clean module that is not clean.
 */
export function templatedDecisionActions(): TemplatedAction[] {
  const out: TemplatedAction[] = [];
  // `action: ` followed by a template literal or a bare identifier/member expression, never a quoted string.
  const TEMPLATED = /\baction:\s*(`[^`]*`|(?!')[A-Za-z_$][\w$.?[\]']*)/g;
  for (const m of MODULES) {
    const dir = join(REPO_ROOT, `modules/${m.schema}/src`);
    for (const file of sourceFiles(dir)) {
      const lines = readFileSync(file, 'utf8').split('\n');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i] ?? '';
        // `recordAudit`'s own `action:` is a bare verb (`create`, `edit`) in its own vocabulary, not a DR action.
        if (!line.includes('recordDecision') && !/^\s*action:/.test(line)) continue;
        for (const hit of line.matchAll(TEMPLATED)) {
          const expression = (hit[1] ?? '').trim();
          if (expression === '') continue;
          const family = /^`([A-Z][A-Z0-9-]*)\//.exec(expression)?.[1] ?? null;
          out.push({
            module: m.schema,
            file: file.startsWith(REPO_ROOT) ? file.slice(REPO_ROOT.length) : file,
            line: i + 1,
            family,
            expression,
          });
        }
      }
    }
  }
  return out;
}

/**
 * The backlog this check was introduced against: `<module>|<action>` recorded by a command and absent from the
 * catalogue when the check landed. These are WARNINGS so the check can exist today; anything new is an error.
 *
 * Each needs a catalogue row, and a row is trust-control policy, not a value to guess: `owning_module`,
 * `allowed_families`, `is_c4`, `is_c10`, `is_adverse`, `requires_second_approver`,
 * `requires_field_qualification`, `requires_snapshot`, `min_reasoning_chars`, `default_commitments` and
 * `allowed_actor_kinds` all come from the owning module's §1.3 and the commitments it argues from. A wrong
 * `is_adverse` or `requires_second_approver` silently weakens a commitment, which is why these are reported here
 * rather than invented. Delete each line as its migration lands.
 */
export const KNOWN_UNCATALOGUED_DECISION_ACTIONS: readonly string[] = [
  // 11 Profile (8 literals) is gone: catalogued by
  // `20261016180000_standing_seed_profile_decision_actions.sql`, with every flag column taken from 11 §3.3, §3.4,
  // §3.6 and §9.1 and each value the documents do not state recorded as `[decided in build]` in the migration
  // header. That migration catalogues ELEVEN actions, not the eight this list held: `CRED/verify`,
  // `CRED/request_info` and `CRED/unverifiable` are returned by `profile.decisionActionFor(result)` and reach
  // `recordDecision` as a bare identifier, so the literal reader below never saw them and they appeared on no
  // backlog — `templatedDecisionActions()` reports the call site as unreadable, which is what surfaced them.
  // What that migration deliberately did NOT do is flip `is_c4` true on the six actions whose commands pass C4 in
  // `commitments`: `standing.record_decision` reads `is_c4` as two demands, evidence AND a review route, and not
  // one profile command passes `reviewRoute`, so a true flag would refuse the very commands the catalogue rows
  // exist to unblock. 11's review route is a policy decision (25, then 18's account review); see the header.
  // 14 Staffing (12) and 15 Work (2) are gone: catalogued by
  // `20261016170000_standing_seed_staffing_demand_decision_actions.sql` and
  // `20261016170100_standing_seed_work_decision_actions.sql`, each flag column taken from 14 §3.x/§5.1 and
  // 15 §3.4/§5.1 with every value the documents do not state recorded as `[decided in build]` in the migration
  // header. The five those migrations left — the per-notice ending actions `ENG-END/<reason code>` (`quality`,
  // `client_scope_reduced`, `client_paused`, `engagement_complete`, `practitioner_request`), built at run time in
  // `modules/staffing/src/commands/_endings.ts` and `_direct-ending.ts` where `ACTION_LITERAL` cannot see them —
  // are catalogued by `20261016180100_standing_seed_staffing_ending_reason_actions.sql`. Until then no ending
  // notice could be issued for any of the five, so C2 Notice and Wind-Down Pay had no path at all.
  //
  // ONE GAP IS SHARED BY BOTH MIGRATIONS AND IS NOT A CODE CHANGE. `is_c4` is false on 11's six C4 actions and on
  // `ENG-END/quality`, because `standing.record_decision` demands a `reviewRoute` for a C4 action and
  // `reviewRoute` is `{ type, slaCode }` with both required — and `platform.sla_definitions` has NO account-review
  // clock (`SLA-APPEAL`, `SLA-CHALLENGE`, `SLA-HOLD-REVIEW`, `SLA-IDV-REVIEW`, `SLA-LOCK-REVIEW`,
  // `SLA-BREAK-GLASS-REVIEW` are all something else). Naming one would invent an operational control with a
  // target parameter and a ledger metric behind it. 18 owes that definition; the commands then pass the route and
  // `is_c4` flips true in a later reference migration. Both migration headers say so in full.
];
