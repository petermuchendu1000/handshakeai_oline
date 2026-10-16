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
export function usedDecisionActions(): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const m of MODULES) {
    const dir = join(REPO_ROOT, `modules/${m.schema}/src`);
    const found = new Set<string>();
    for (const file of sourceFiles(dir)) {
      for (const hit of readFileSync(file, 'utf8').matchAll(ACTION_LITERAL)) found.add(hit[1] as string);
    }
    if (found.size > 0) out.set(m.schema, found);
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
  // 11 Profile: the whole identity-verification decision path, plus the background check and two credential
  // outcomes. Not one of these decisions can be recorded, so not one of the commands can complete.
  'profile|BGC/clear',
  'profile|CRED/expire',
  'profile|CRED/refer_forgery',
  'profile|IDV/manual_pass',
  'profile|IDV/name_change',
  'profile|IDV/pass',
  'profile|IDV/refer_ts',
  'profile|IDV/request_check',
  // 14 Staffing (12) and 15 Work (2) are gone: catalogued by
  // `20261016170000_standing_seed_staffing_demand_decision_actions.sql` and
  // `20261016170100_standing_seed_work_decision_actions.sql`, each flag column taken from 14 §3.x/§5.1 and
  // 15 §3.4/§5.1 with every value the documents do not state recorded as `[decided in build]` in the migration
  // header. What those migrations deliberately did NOT catalogue is not on this backlog either, because the
  // literal reader cannot see it: the per-notice ending actions `ENG-END/<reason code>` (`quality`,
  // `client_scope_reduced`, `client_paused`, `engagement_complete`, `practitioner_request`) are built at run time
  // from the notice's own reason code in `modules/staffing/src/commands/_endings.ts` and `_direct-ending.ts`, so
  // `ACTION_LITERAL` never matches them and all five stay refused. `ENG-END/quality` is 14's one C4 adverse
  // action (14 §1.3, §4.10 item 4) and needs its evidence minimum, review route and snapshot decided together.
];
