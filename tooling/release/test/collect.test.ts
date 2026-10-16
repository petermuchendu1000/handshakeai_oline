/**
 * `src/cli-collect.ts` (`pnpm release:vitest`): the merge of the per-package Vitest reports into the one
 * `--vitest` file `cli-enforcement.ts` takes. The CLI is run as a child process, because what matters about it is
 * the behaviour at its edges — which files it picks up, and that it fails instead of writing an empty report.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { beforeAll, describe, expect, it } from 'vitest';
import { mergeResults, parseVitest } from '../src/enforcement.ts';

const run = promisify(execFile);
const CLI = resolve(fileURLToPath(new URL('../src/cli-collect.ts', import.meta.url)));
const TSX = resolve(fileURLToPath(new URL('../node_modules/.bin/tsx', import.meta.url)));

/** One Vitest JSON report with one `describe` holding the given `[title, status]` pairs. */
function report(cases: readonly (readonly [string, string])[]): string {
  return JSON.stringify({
    numTotalTests: cases.length,
    testResults: [
      {
        name: '/repo/test/x.test.ts',
        assertionResults: cases.map(([title, status]) => ({ ancestorTitles: [], title, fullName: title, status })),
      },
    ],
  });
}

async function collect(root: string, ...args: string[]): Promise<{ code: number; stderr: string }> {
  try {
    const { stderr } = await run(TSX, [CLI, '--root', root, '--out', join(root, 'out', 'vitest.json'), ...args]);
    return { code: 0, stderr };
  } catch (error) {
    const e = error as { code?: number; stderr?: string };
    return { code: e.code ?? 1, stderr: e.stderr ?? '' };
  }
}

describe('release:vitest (33 §7.2)', () => {
  let root = '';

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'pantheons-collect-'));
    await mkdir(join(root, 'modules', 'pay', '.enforcement'), { recursive: true });
    await mkdir(join(root, 'modules', 'standing', '.enforcement'), { recursive: true });
    await mkdir(join(root, 'node_modules', 'elsewhere', '.enforcement'), { recursive: true });
    await writeFile(
      join(root, 'modules', 'pay', '.enforcement', 'vitest-test-unit.json'),
      report([['pay.c5.no_negative_without_fraud_finding refuses it', 'passed']]),
    );
    // The same package, a second task: the two files must both be read, which is why the preset puts the task
    // name in the file name rather than letting test:prop overwrite test:unit's report.
    await writeFile(
      join(root, 'modules', 'pay', '.enforcement', 'vitest-test-prop.json'),
      report([['pay.c5.no_negative_without_fraud_finding holds for any sequence', 'failed']]),
    );
    await writeFile(
      join(root, 'modules', 'standing', '.enforcement', 'vitest-test-int.json'),
      report([['standing.dr_chain_verifies', 'passed']]),
    );
    // Neither of these is a source: one is inside node_modules, the other is a merge output.
    await writeFile(join(root, 'node_modules', 'elsewhere', '.enforcement', 'vitest-test-unit.json'), report([['pay.c1.overrun_paid_to_cap', 'passed']]));
    await writeFile(join(root, 'modules', 'pay', '.enforcement', 'vitest.json'), report([['pay.c1.overrun_paid_to_cap', 'passed']]));
  });

  it('merges every package and task into one report parseVitest reads whole', async () => {
    const { code, stderr } = await collect(root);
    expect(code).toBe(0);
    expect(stderr).toContain('3 report(s)');
    const merged = JSON.parse(await readFile(join(root, 'out', 'vitest.json'), 'utf8')) as unknown;
    // Sources are read in file-name order, so `test-prop` precedes `test-unit`; the merge is deterministic.
    expect(parseVitest(merged)).toEqual([
      { testName: 'pay.c5.no_negative_without_fraud_finding', outcome: 'fail' },
      { testName: 'pay.c5.no_negative_without_fraud_finding', outcome: 'pass' },
      { testName: 'standing.dr_chain_verifies', outcome: 'pass' },
    ]);
    // And what the reporter makes of it: one row per control, the worst outcome of every case carrying its ID.
    expect(mergeResults(parseVitest(merged))).toEqual([
      { testName: 'pay.c5.no_negative_without_fraud_finding', outcome: 'fail' },
      { testName: 'standing.dr_chain_verifies', outcome: 'pass' },
    ]);
  });

  it('fails rather than writing an empty report when no suite produced one', async () => {
    const empty = await mkdtemp(join(tmpdir(), 'pantheons-collect-empty-'));
    const { code, stderr } = await collect(empty);
    expect(code).not.toBe(0);
    expect(stderr).toContain('Refusing to write an empty report');
  });

  it('--allow-empty writes the empty report a reviewer artefact may legitimately hold', async () => {
    const empty = await mkdtemp(join(tmpdir(), 'pantheons-collect-empty-ok-'));
    const { code } = await collect(empty, '--allow-empty');
    expect(code).toBe(0);
    expect(JSON.parse(await readFile(join(empty, 'out', 'vitest.json'), 'utf8'))).toEqual({ testResults: [] });
  });

  it('--require-ids fails when the suites that ran carry no control test id', async () => {
    const noIds = await mkdtemp(join(tmpdir(), 'pantheons-collect-noids-'));
    await mkdir(join(noIds, 'packages', 'ui', '.enforcement'), { recursive: true });
    await writeFile(join(noIds, 'packages', 'ui', '.enforcement', 'vitest-test-unit.json'), report([['renders a button', 'passed']]));
    expect((await collect(noIds)).code).toBe(0);
    const { code, stderr } = await collect(noIds, '--require-ids');
    expect(code).not.toBe(0);
    expect(stderr).toContain('none of which carries a test ID');
  });

  it('fails loudly on a file that is not a Vitest report', async () => {
    const bad = await mkdtemp(join(tmpdir(), 'pantheons-collect-bad-'));
    await mkdir(join(bad, 'p', '.enforcement'), { recursive: true });
    await writeFile(join(bad, 'p', '.enforcement', 'vitest-test-unit.json'), '{"ok":true}');
    const { code, stderr } = await collect(bad);
    expect(code).not.toBe(0);
    expect(stderr).toContain('has no testResults array');
  });
});
