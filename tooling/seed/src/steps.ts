/**
 * The step runner. A profile is a list of named steps; each step either completes or fails, and a failure is
 * reported with the command that failed and its error code and details, never papered over. The seeder keeps
 * going after a failure so that one broken hand-off does not hide the next ten.
 */
import type { Result } from '@pantheons/kernel';

export interface StepOutcome {
  readonly id: string;
  readonly title: string;
  readonly status: 'ok' | 'failed' | 'skipped';
  readonly detail?: string;
  readonly notes: readonly string[];
}

export class StepFailure extends Error {
  constructor(readonly detail: string) {
    super(detail);
  }
}

/**
 * A step that cannot run yet for a reason already known and named, a §3.5 `preview` area or an `e2e` persona whose
 * world is blocked on a defect or a founder decision. It reports SKIP, not FAIL, and does not make the run
 * non-zero.
 *
 * The distinction is not cosmetic, and getting it wrong broke CI: `preview` and `e2e` were written as scorecards in
 * which an unbuilt area FAILED, so `pnpm seed --profile=e2e` exited 1, and the `e2e` job runs that seed inside a
 * `bash -e` step, so the step aborted before Playwright ran and the job died on "`.enforcement/playwright.json`
 * was not written". A known gap is not a regression; conflating the two means CI cannot tell me when the seeder
 * actually breaks, which is the only thing I want it to tell me. FAIL is now reserved for exactly that.
 */
export class StepSkipped extends Error {
  constructor(readonly detail: string) {
    super(detail);
  }
}

export class StepContext {
  readonly notes: string[] = [];

  note(text: string): void {
    this.notes.push(text);
    console.log(`      · ${text}`);
  }

  /** Unwraps a command/query Result, failing the step with the module's own error code and details. */
  expect<T>(label: string, result: Result<T>): T {
    if (!result.ok) {
      const details = result.error.details ? ` ${JSON.stringify(result.error.details)}` : '';
      throw new StepFailure(`${label} → ${result.error.code}${details}`);
    }
    return result.value;
  }

  /** Like `expect`, but returns null instead of failing the step (for optional/secondary assertions). */
  soft<T>(label: string, result: Result<T>): T | null {
    if (!result.ok) {
      this.note(`[soft] ${label} → ${result.error.code}${result.error.details ? ` ${JSON.stringify(result.error.details)}` : ''}`);
      return null;
    }
    return result.value;
  }
}

export interface Step {
  readonly id: string;
  readonly title: string;
  readonly run: (ctx: StepContext) => Promise<void>;
}

export async function runSteps(steps: readonly Step[]): Promise<readonly StepOutcome[]> {
  const outcomes: StepOutcome[] = [];
  for (const step of steps) {
    console.log(`\n── ${step.id}  ${step.title}`);
    const ctx = new StepContext();
    try {
      await step.run(ctx);
      outcomes.push({ id: step.id, title: step.title, status: 'ok', notes: ctx.notes });
      console.log(`   ✓ ${step.id}`);
    } catch (error) {
      if (error instanceof StepSkipped) {
        outcomes.push({ id: step.id, title: step.title, status: 'skipped', detail: error.detail, notes: ctx.notes });
        console.log(`   ⊘ ${step.id}  ${error.detail}`);
        continue;
      }
      const detail = error instanceof StepFailure ? error.detail : `${(error as Error).name}: ${(error as Error).message}`;
      outcomes.push({ id: step.id, title: step.title, status: 'failed', detail, notes: ctx.notes });
      console.log(`   ✗ ${step.id}  ${detail}`);
      if (!(error instanceof StepFailure)) console.log((error as Error).stack?.split('\n').slice(1, 6).join('\n'));
    }
  }
  return outcomes;
}

export function printSummary(outcomes: readonly StepOutcome[]): void {
  console.log('\n══ summary ══');
  for (const o of outcomes) console.log(`${o.status === 'ok' ? 'PASS' : o.status === 'skipped' ? 'SKIP' : 'FAIL'}  ${o.id}  ${o.title}${o.detail ? `\n        ${o.detail}` : ''}`);
  const failed = outcomes.filter((o) => o.status === 'failed').length;
  const skipped = outcomes.filter((o) => o.status === 'skipped').length;
  console.log(`\n${outcomes.length - failed - skipped}/${outcomes.length} steps completed${skipped > 0 ? `, ${skipped} skipped on a named blocker` : ''}${failed > 0 ? `, ${failed} FAILED` : ''}.`);
}
