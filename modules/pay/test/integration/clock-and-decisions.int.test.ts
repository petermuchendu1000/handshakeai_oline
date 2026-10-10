/**
 * Two module-wide invariants of 17, checked against real Postgres.
 *
 * 1. Decision records: `standing.record_decision` refuses a DR whose `commitments` drop any commitment declared by
 *    the action type or the reason code (`STANDING.COMMITMENTS_REMOVED`). Naming the wrong action is therefore fatal
 *    at runtime and invisible at compile time — `pay.PublishRateMethodVersion` named `RATE/rail_change` (C20) with
 *    C3/C17/C18, so no rate method could ever be published. This test reads every `ctx.recordDecision` call in the
 *    module and asserts the subset rule against the seeded catalogues, so a wrong action fails here, not in a seeder.
 * 2. Clocks: a command judges due-ness by `ctx.now`, never the database's `now()` (00 §7.2). `pay.CloseCycle` read
 *    `now()`, so on an injected clock no cycle could ever close. Both directions are checked: a cycle past its
 *    cutoff on the injected clock closes even though the database clock says otherwise, and a cycle whose cutoff is
 *    in the database's past but the injected clock's future stays open.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Harness } from '@pantheons/testing/db';
import { afterAll, describe, expect, test } from 'vitest';
import { CloseCycle } from '../../src/commands/close-cycle';
import { createPayHarness, fixedClock, harness, reference, system } from './fixtures';

afterAll(async () => { await harness.closeDb(); });

// ---- 1. Decision-record commitments -------------------------------------------------------------------------------

const COMMANDS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'commands');

interface DecisionCall {
  readonly file: string;
  readonly line: number;
  readonly actions: string[];
  /** Reason codes this call can name, as `family/code`. */
  readonly reasonCodes: string[];
  /** Families whose every seeded code this call can name, when the code is only known at runtime. */
  readonly reasonFamilies: string[];
  /** The literal `commitments` array, or null when the call passes none. */
  readonly commitments: string[] | null;
  /** `family/code` → commitments, when the call picks them from a map keyed by the input's reason code. */
  readonly perReasonCommitments: Map<string, string[]> | null;
}

/** The object literal passed to `ctx.recordDecision({ … })`, by brace matching from the call. */
function literalAt(source: string, from: number): string {
  let depth = 0;
  for (let i = from; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') { depth -= 1; if (depth === 0) return source.slice(from, i + 1); }
  }
  throw new Error('unbalanced recordDecision literal');
}

/** The values of `reasonCode: z.enum([…])` in the command's input schema, when it has one. */
function inputReasonEnum(source: string): string[] {
  const field = /reasonCode:\s*z\.enum\(\[([^\]]*)\]\)/.exec(source)?.[1];
  return field === undefined ? [] : [...field.matchAll(/'([a-z_]+)'/g)].map((m) => m[1] as string);
}

/** `const NAME = { reason: ['C1','C5'], … }` in the same file, when the call indexes it by the input reason code. */
function perReasonMap(source: string, name: string, family: string): Map<string, string[]> {
  const start = source.indexOf(`const ${name} = {`);
  if (start < 0) throw new Error(`${name} is not declared in the same file`);
  const body = literalAt(source, source.indexOf('{', start));
  const out = new Map<string, string[]>();
  for (const entry of body.matchAll(/([a-z_]+):\s*\[([^\]]*)\]/g)) {
    out.set(`${family}/${entry[1] as string}`, [...(entry[2] as string).matchAll(/'(C\d+)'/g)].map((m) => m[1] as string));
  }
  return out;
}

function decisionCalls(): DecisionCall[] {
  const calls: DecisionCall[] = [];
  for (const name of readdirSync(COMMANDS_DIR).filter((f) => f.endsWith('.ts')).sort()) {
    const source = readFileSync(join(COMMANDS_DIR, name), 'utf8');
    for (const match of source.matchAll(/recordDecision\(\{/g)) {
      const start = (match.index ?? 0) + match[0].length - 1;
      const body = literalAt(source, start);
      const actionField = /action:\s*([^,]+?),/.exec(body)?.[1] ?? '';
      const reasonField = /reasonCode:\s*(.+?),\s*(?:reasoning|subject|commitments|facts|secondApprover|proposedByRule)/s.exec(body)?.[1] ?? '';
      const commitmentField = /commitments:\s*\[([^\]]*)\]/.exec(body)?.[1];
      const mapped = /commitments:\s*\[\.\.\.([A-Za-z_][A-Za-z_0-9]*)\[input\.reasonCode\]\]/.exec(body)?.[1];
      // `PAY-ADJ/${input.reasonCode}`: the input enum names exactly the codes this command can record.
      const templated = [...reasonField.matchAll(/`([A-Za-z-]+)\/\$\{([^}]+)\}`/g)].map((m) => ({ family: m[1] as string, expression: m[2] as string }));
      const fromInput = templated.filter((t) => t.expression === 'input.reasonCode');
      const enumCodes = fromInput.length > 0 ? inputReasonEnum(source) : [];
      // A code read from a stored row (`hold.reasonCode`): the command's declared `reasonFamily` bounds it.
      const storedFamily = /'([A-Za-z-]+)\/[a-z_]+'/.test(reasonField) || templated.length > 0 || reasonField.trim() === ''
        ? null
        : /reasonFamily:\s*'([A-Za-z-]+)'/.exec(source)?.[1] ?? null;
      calls.push({
        file: name,
        line: source.slice(0, start).split('\n').length,
        actions: [...actionField.matchAll(/'([A-Z][A-Za-z-]*\/[a-z_]+)'/g)].map((m) => m[1] as string),
        reasonCodes: [
          ...[...reasonField.matchAll(/'([A-Za-z-]+\/[a-z_]+)'/g)].map((m) => m[1] as string),
          ...fromInput.flatMap((t) => enumCodes.map((c) => `${t.family}/${c}`)),
        ],
        // A code chosen by anything other than the input enum: every seeded code of the family must be covered.
        reasonFamilies: [...templated.filter((t) => t.expression !== 'input.reasonCode').map((t) => t.family), ...(storedFamily === null ? [] : [storedFamily])],
        commitments: commitmentField === undefined || mapped !== undefined ? null : [...commitmentField.matchAll(/'(C\d+)'/g)].map((m) => m[1] as string),
        perReasonCommitments: mapped === undefined ? null : perReasonMap(source, mapped, fromInput[0]?.family ?? ''),
      });
    }
  }
  return calls;
}

describe('every pay decision record keeps the commitments its action and reason code declare', () => {
  test('PAY-DR: action and reason-code default commitments are a subset of each recorded DR', async () => {
    const calls = decisionCalls();
    expect(calls.length).toBeGreaterThan(15);

    await harness.withRollback(async (h) => {
      const actionRows = await h.sql<{ action: string; commitments: string[] }>('writer_standing', `select action, default_commitments as commitments from standing.decision_action_types`);
      const codeRows = await h.sql<{ code: string; family: string; commitments: string[] }>('writer_standing', `select code, family, default_commitments as commitments from standing.reason_codes where is_active`);
      expect(actionRows.length).toBeGreaterThan(0);
      expect(codeRows.length).toBeGreaterThan(0);
      const actions = new Map(actionRows.map((r) => [r.action, r.commitments]));
      const codes = new Map(codeRows.map((r) => [`${r.family}/${r.code}`, r.commitments]));

      const problems: string[] = [];
      for (const call of calls) {
        const where = `${call.file}:${call.line}`;
        if (call.actions.length === 0) { problems.push(`${where}: no action literal found`); continue; }
        const reasonKeys = [
          ...call.reasonCodes,
          ...call.reasonFamilies.flatMap((family) => [...codes.keys()].filter((k) => k.startsWith(`${family}/`))),
        ];
        if (reasonKeys.length === 0 && call.reasonCodes.length === 0 && call.reasonFamilies.length === 0) problems.push(`${where}: no reason code literal found`);
        for (const action of call.actions) {
          const actionCommitments = actions.get(action);
          if (actionCommitments === undefined) { problems.push(`${where}: action ${action} is not a seeded decision action type`); continue; }
          for (const key of reasonKeys.length > 0 ? reasonKeys : [null]) {
            const codeCommitments = key === null ? [] : codes.get(key);
            if (codeCommitments === undefined) { problems.push(`${where}: reason code ${String(key)} is not a seeded, active reason code`); continue; }
            const recorded = call.perReasonCommitments === null ? call.commitments : call.perReasonCommitments.get(key ?? '') ?? null;
            if (call.perReasonCommitments !== null && recorded === null) { problems.push(`${where}: reason ${String(key)} has no entry in the per-reason commitments map`); continue; }
            // A DR without an explicit `commitments` array inherits the required set, so it can never drop one.
            if (recorded === null) continue;
            const required = [...new Set([...actionCommitments, ...codeCommitments])];
            const missing = required.filter((c) => !recorded.includes(c));
            if (missing.length > 0) problems.push(`${where}: ${action} + ${String(key)} requires ${required.sort().join(',')} but the DR records ${recorded.join(',')} (missing ${missing.join(',')})`);
          }
        }
      }
      expect(problems).toEqual([]);
    });
  });

  test('PAY-DR: publishing a rate method version is RATE/publish, not the rail-change action', async () => {
    const source = readFileSync(join(COMMANDS_DIR, 'rate-methods.ts'), 'utf8');
    const publish = source.slice(source.indexOf('export const PublishRateMethodVersion'));
    const action = /recordDecision\(\{\s*action:\s*'([^']+)'/.exec(publish)?.[1];
    expect(action).toBe('RATE/publish');

    await harness.withRollback(async (h) => {
      const rows = await h.sql<{ action: string; commitments: string[] }>('writer_standing', `select action, default_commitments as commitments from standing.decision_action_types where action = $1`, [action as string]);
      const declared = [...(/commitments:\s*\[([^\]]*)\]/.exec(publish)?.[1] ?? '').matchAll(/'(C\d+)'/g)].map((m) => m[1] as string);
      expect(rows[0]?.commitments.every((c) => declared.includes(c))).toBe(true);
    });
  });
});

// ---- 2. CloseCycle on an injected clock ---------------------------------------------------------------------------

const DAY = 86_400_000;

/** Moves the one open cycle's window so its cutoff sits `offsetMs` from the real instant. */
async function moveCutoff(h: Harness, cycleId: string, offsetMs: number): Promise<void> {
  await h.sql('writer_pay', `update pay.pay_cycles
      set period_start_at = $2::timestamptz - interval '14 days', cutoff_at = $2::timestamptz,
          scheduled_pay_on = ($2::timestamptz + interval '5 days')::date, send_not_before_at = $2::timestamptz + interval '5 days'
    where id = $1`, [cycleId, new Date(Date.now() + offsetMs).toISOString()]);
}

describe('pay.CloseCycle judges the cutoff by ctx.now', () => {
  test('PAY-CLK: a cycle past its cutoff on the injected clock closes, though the database clock says it has not', async () => {
    const future = createPayHarness({ clock: fixedClock(3 * DAY) });
    try {
      await future.withRollback(async (h) => {
        const ref = await reference(h);
        // Cutoff two days in the database's future; the injected clock stands three days ahead of it.
        await moveCutoff(h, ref.cycleId, 2 * DAY);
        const closed = await h.command(CloseCycle, system('pay.close_cycle'), {});
        expect(closed.ok).toBe(true);
        if (!closed.ok) return;
        expect(closed.value.closedCycleId).toBe(ref.cycleId);
        expect(closed.value.openedCycleId).not.toBeNull();
        const rows = await h.sql<{ status: string; closed_at: Date | null }>('writer_pay', `select status, closed_at from pay.pay_cycles where id = $1`, [ref.cycleId]);
        expect(rows[0]?.status).toBe('closed');
        // The close is stamped with the injected instant, not the database's.
        expect((rows[0]?.closed_at as Date).getTime()).toBeGreaterThan(Date.now() + 2 * DAY);
      });
    } finally {
      await future.closeDb();
    }
  });

  test('PAY-CLK: a cycle whose cutoff has passed only on the database clock stays open', async () => {
    const past = createPayHarness({ clock: fixedClock(-3 * DAY) });
    try {
      await past.withRollback(async (h) => {
        const ref = await reference(h);
        // Cutoff one day in the database's past, but still a day ahead of the injected clock.
        await moveCutoff(h, ref.cycleId, -1 * DAY);
        const closed = await h.command(CloseCycle, system('pay.close_cycle'), {});
        expect(closed.ok).toBe(true);
        if (!closed.ok) return;
        expect(closed.value.closedCycleId).toBeNull();
        expect(closed.value.openedCycleId).toBeNull();
        const rows = await h.sql<{ status: string }>('writer_pay', `select status from pay.pay_cycles where id = $1`, [ref.cycleId]);
        expect(rows[0]?.status).toBe('open');
      });
    } finally {
      await past.closeDb();
    }
  });
});
