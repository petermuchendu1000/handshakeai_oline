/**
 * Decision Record REASON CODES as data, for check 13: the shape each module records against the families its
 * action allows.
 *
 * `standing.record_decision` resolves `reasonCode` by splitting it on `/` (migration
 * `20261008200100_standing_create_kernel_commands.sql`, step 2): family before the slash, code after, looked up
 * in the PUBLISHED taxonomy version, then checked against the action's `allowed_families`. So a reason code
 * without its family — `'publish'` rather than `'GOLD/publish'` — splits to the family `publish` and the empty
 * code, matches nothing, and the command fails `STANDING.REASON_CODE_NOT_CURRENT`. Exactly as with an
 * uncatalogued action, the command cannot write at all, and the failure names the string but not what is wrong
 * with it. Five literals were in that state when this check landed, among them both of
 * `quality.PublishGoldSetVersion` and `quality.PublishAgreementMethodVersion`, whose codes DO exist in the
 * taxonomy under the right family.
 *
 * What this reads and what it deliberately does not:
 *
 * - The SHAPE of every literal `reasonCode` at a `recordDecision` call, and its FAMILY against the
 *   `allowed_families` of the action recorded in the same call. Both are statically decidable from the
 *   repository, and together they are the two things `record_decision` checks before the taxonomy lookup.
 * - NOT whether the code exists in the published taxonomy. Codes arrive through `standing.seed_reason_codes`
 *   calls whose payloads are JSON spread over four migrations and are re-published as a new version each time;
 *   a static reader for that would be guessing at which version is published. The database answers it, and
 *   `test:ids` with `--tap` is where a database-backed check belongs.
 * - A non-literal reason code (`input.reasonCode`, a ternary, a lookup table, a template string) is REPORTED as
 *   a warning, never passed over. There are more of those than literals, several of them bare values flowing
 *   from a command input, and a gate that silently skips what it cannot read is worse than no gate — the same
 *   rule check 11 follows for payload reads it cannot name.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { MODULES, REPO_ROOT } from '../docs.js';

const MIGRATIONS = join(REPO_ROOT, 'supabase/migrations');
/**
 * One catalogue row: the action and its `allowed_families` array literal. Read here rather than from
 * `decision-actions.ts` so the two checks do not share a parser — this one needs the families column, that one
 * needs only the key, and the row may wrap after any column.
 */
const CATALOGUE_ROW = /\('([A-Z][A-Z0-9-]*\/[a-z][a-z0-9_]*)'\s*,\s*'([a-z]+)'\s*,\s*'\{([^}]*)\}'/g;

/** `action` → the families its catalogue row admits (what `record_decision` checks the reason code's family against). */
export function decisionActionFamilies(): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql'))) {
    const sql = readFileSync(join(MIGRATIONS, file), 'utf8');
    if (!sql.includes('insert into standing.decision_action_types')) continue;
    for (const m of sql.matchAll(CATALOGUE_ROW)) {
      const action = m[1] as string;
      const families = (m[3] as string).split(',').map((f) => f.trim()).filter((f) => f !== '');
      out.set(action, new Set([...(out.get(action) ?? []), ...families]));
    }
  }
  return out;
}

export interface RecordedReasonCode {
  readonly module: string;
  readonly file: string;
  readonly line: number;
  /** The action recorded in the same call, or null when it comes from a spread the scanner cannot follow. */
  readonly action: string | null;
  /** The literal reason code, or null when the expression is not a literal. */
  readonly code: string | null;
  /** The source text of a non-literal expression, for the warning. */
  readonly expression: string | null;
  /**
   * `call` for a `reasonCode` beside a `recordDecision`, `default` for a zod `.default('…')` in a command's
   * input schema. A default has no action to check the family against, but its SHAPE is still decidable — and
   * that is where `work.PublishBriefConfigVersion`'s `CONFIG-PUBLISH` hid, invisible to the first version of
   * this scan, because the call site only passes `input.reasonCode` through.
   */
  readonly kind: 'call' | 'default';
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

/**
 * Every `recordDecision` call in module source, with its reason code and the action beside it.
 *
 * The call is read as a 14-line window from the `recordDecision(` token, which covers every call in the
 * repository today (the longest spans nine lines). A window that holds no `reasonCode` at all is a wrapper that
 * forwards someone else's input — `profile/commands/support.ts` is one — and carries no claim to check, so it is
 * left out rather than reported.
 */
export function recordedReasonCodes(): RecordedReasonCode[] {
  const out: RecordedReasonCode[] = [];
  for (const m of MODULES) {
    const dir = join(REPO_ROOT, `modules/${m.schema}/src`);
    for (const file of sourceFiles(dir)) {
      const lines = readFileSync(file, 'utf8').split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (!lines[i]?.includes('recordDecision(')) continue;
        const window = lines.slice(i, i + 14).join('\n');
        const body = window.slice(window.indexOf('recordDecision('));
        const rc = /reasonCode:\s*('([^']*)'|[^,\n}]+)/.exec(body);
        if (!rc) continue;
        const action = /action:\s*'([^']+)'/.exec(body)?.[1] ?? null;
        out.push({
          module: m.schema,
          // REPO_ROOT already carries a trailing slash (`fileURLToPath` of a directory URL), so the separator
          // must not be added again or the prefix never matches and every finding names an absolute path.
          file: file.startsWith(REPO_ROOT) ? file.slice(REPO_ROOT.length) : file,
          line: i + 1,
          action,
          code: rc[2] ?? null,
          expression: rc[2] === undefined ? (rc[1] ?? '').trim() : null,
          kind: 'call',
        });
      }
      // A `reasonCode` DEFAULT in a command's input schema. It reaches the recorder whenever the caller omits
      // the field, so a malformed one is the same dead command — and the call site shows only
      // `input.reasonCode`, which this scan reports as unreadable and cannot judge.
      //
      // Only in a file that records a decision at all: `work.WithdrawItems` has a `reasonCode` input and is
      // `consequential: false`, so its default is a withdrawal reason and nothing to do with 18's taxonomy.
      if (!lines.some((l) => l.includes('recordDecision('))) continue;
      for (let i = 0; i < lines.length; i++) {
        const d = /\breasonCode:\s*z\b[^,\n]*?\.default\('([^']*)'\)/.exec(lines[i] ?? '');
        if (!d) continue;
        out.push({
          module: m.schema,
          file: file.startsWith(REPO_ROOT) ? file.slice(REPO_ROOT.length) : file,
          line: i + 1,
          action: null,
          code: d[1] ?? '',
          expression: null,
          kind: 'default',
        });
      }
    }
  }
  return out;
}

/**
 * The backlog this check was introduced against: `<module>|<reason code>` recorded in the wrong shape when the
 * check landed and not yet corrected. WARNINGS, so the check can exist today; anything new is an error.
 *
 * Empty, and the one entry it held is the model for the next: `work|TIME-CREDIT-OUTAGE` was listed only because
 * `TIME-CREDIT` had a family row but no codes at all in the taxonomy, so correcting the shape alone would not have
 * made `work.CreditOutageTime` work — the code had to land with the `TIME-CREDIT/outage` catalogue row, which was
 * itself on check 12's backlog. Both landed together in `20261016170100_standing_seed_work_decision_actions.sql`
 * and `d0f0edb`, which also corrected `work.PublishBriefConfigVersion`'s `CONFIG-PUBLISH` default — a malformed
 * code this check could not see, because it is a zod `.default()` and not a literal at the `recordDecision` call.
 * The other three literals (`iam` `ACCESS/review_not_confirmed`, `quality` `GOLD/publish` and
 * `METHOD/method_published`) were fixed with this check rather than listed, because all three codes already
 * existed in the taxonomy under exactly the family their action allows — nothing was owed but the prefix.
 */
export const KNOWN_MALFORMED_REASON_CODES: readonly string[] = [];
