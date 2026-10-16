// @vitest-environment node
/**
 * The restore drill's domain-check loop, guarded structurally.
 *
 * `standing.drill.dr_chain_verifies` is the one row of `drill-checks.tsv` whose verdict the runner
 * does not take from the SQL alone: `33` §10.3 adds "AND the last day root equals the manifest",
 * which a function inside the restored database cannot answer. That makes the ORDER of the two
 * guards load-bearing, and getting it wrong is invisible — the drill still runs, still reports, and
 * is simply wrong about a state nobody is looking at yet.
 *
 * What went wrong: `standing.drill_verify_chain()` returns FALSE when decision records exist and no
 * chain day has been sealed. The runner's manifest branch was written to record exactly that state
 * `skipped` ("no DR chain yet"), but sat AFTER the generic "SQL did not answer t → failed" branch,
 * so it was unreachable whenever a single decision record existed. A system in its first day has
 * records and no sealed day by design — `standing.SealChainDay` refuses a day that has not ended
 * (`STANDING.CHAIN_DAY_NOT_ENDED`) — so the first restore drill after launch reported `failed` for
 * a database that had lost nothing. Measured on a seeded database: 53 decision records, 0 rows in
 * `standing.decision_chain_days`, check reported `failed`.
 *
 * These assertions pin the order and the two branches, so putting them back the other way round
 * fails here instead of in a monthly drill nobody can reproduce.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SCRIPT = readFileSync(
  fileURLToPath(new URL('../sh/restore-drill.sh', import.meta.url)),
  'utf8',
);

/** The body of the `drill-checks.tsv` loop, which is the only place these guards may live. */
function domainCheckLoop(): string {
  const start = SCRIPT.indexOf("while IFS=$'\\t' read -r test_id requires sql; do");
  const end = SCRIPT.indexOf('done < "$ops_dir/drill-checks.tsv"', start);
  expect(start, 'the domain-check loop').toBeGreaterThan(-1);
  expect(end, 'the end of the domain-check loop').toBeGreaterThan(start);
  return SCRIPT.slice(start, end);
}

describe('restore-drill domain checks', () => {
  const loop = domainCheckLoop();

  it('reads the manifest for the chain check BEFORE judging the SQL answer', () => {
    const manifestGuard = loop.indexOf('if [[ "$want" == $\'none\\tnone\' ]]; then');
    const sqlVerdict = loop.indexOf('record "$test_id" failed "$(head -c 500');
    expect(manifestGuard, 'the "manifest names no sealed chain day" guard').toBeGreaterThan(-1);
    expect(sqlVerdict, 'the generic "SQL did not answer t" verdict').toBeGreaterThan(-1);
    // The whole point: the skip has to be reachable while decision records exist unsealed.
    expect(manifestGuard).toBeLessThan(sqlVerdict);
  });

  it('still fails a check whose function is present and whose SQL does not answer t', () => {
    // The fix must not turn a real chain failure into a skip. The SQL verdict stays, and stays
    // ahead of the day-root comparison, which only a chain that verified may reach.
    const sqlVerdict = loop.indexOf('record "$test_id" failed "$(head -c 500');
    const dayRootCompare = loop.indexOf('chain verifies but the last day root is not the manifest');
    expect(dayRootCompare).toBeGreaterThan(sqlVerdict);
  });

  it('still skips a check whose required function is absent, which makes the drill incomplete', () => {
    const notInSchema = loop.indexOf('record "$test_id" skipped "not_in_schema:');
    expect(notInSchema).toBeGreaterThan(-1);
    // First of all, before either chain-specific branch: a function that is not there cannot run.
    expect(notInSchema).toBeLessThan(loop.indexOf('if [[ "$want" == $\'none\\tnone\' ]]; then'));
  });

  it('keeps every registry row the drill needs, each naming the function it requires', () => {
    const tsv = readFileSync(
      fileURLToPath(new URL('../drill-checks.tsv', import.meta.url)),
      'utf8',
    );
    const rows = tsv
      .split('\n')
      .filter((l) => l.trim() !== '' && !l.startsWith('#'))
      .map((l) => l.split('\t'));
    expect(rows.map((r) => r[0])).toEqual([
      'standing.drill.dr_chain_verifies',
      'pay.drill.journal_balanced',
      'pay.drill.statements_rederive_sample',
      'ledger.drill.frozen_snapshots_verify',
    ]);
    // Three columns each, and the required function is what `to_regprocedure` is given verbatim.
    for (const row of rows) {
      expect(row).toHaveLength(3);
      expect(row[1]).toMatch(/^[a-z_]+\.[a-z_]+\(.*\)$/);
      expect(row[2]).toContain(row[1]?.split('(')[0] as string);
    }
  });
});
