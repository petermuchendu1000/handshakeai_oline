/**
 * The tripwire for dead `idempotencyKey` inputs (00 §8.5, 26 §3.3, §4.9 item 3; ADR-0042).
 *
 * Eleven commands across four modules declared `idempotencyKey` in their input schema and never referenced it
 * again. The key was validated by zod and discarded: an input that looks like it provides retry safety and does
 * nothing. Nothing failed, because nothing asserted retry safety — so the class survived in eleven places at once
 * while each individual command looked fine on review.
 *
 * This file is worth more than the eleven fixes, because it is the thing that would have caught all eleven. It
 * lives in `apps/web/test` because this is the only package that imports every module (the composition root), and
 * it asserts three properties over EVERY registered command in the system:
 *
 *   1. A command that declares `idempotencyKey` is honoured by someone — the kernel by default, or its own
 *      natural key if and only if it is on the closed list below.
 *   2. That list is closed: a new opt-out fails here until it is added with a reason, so a dead key cannot
 *      reappear by someone copying `idempotency: 'handler'` from a neighbour.
 *   3. The declared FORMAT matches `platform.idempotency_keys` (26 §2.2), so a key zod accepts is a key the
 *      table accepts.
 */
import { describe, expect, it } from 'vitest';
import { IDEMPOTENCY_KEY_MAX_LENGTH, IDEMPOTENCY_KEY_MIN_LENGTH, type AnyCommandDefinition } from '@pantheons/kernel';
import * as comms from '@pantheons/comms';
import * as content from '@pantheons/content';
import * as delivery from '@pantheons/delivery';
import * as iam from '@pantheons/iam';
import * as labs from '@pantheons/labs';
import * as ledger from '@pantheons/ledger';
import * as ops from '@pantheons/ops';
import * as pay from '@pantheons/pay';
import * as platform from '@pantheons/platform';
import * as profile from '@pantheons/profile';
import * as quality from '@pantheons/quality';
import * as record from '@pantheons/record';
import * as staffing from '@pantheons/staffing';
import * as standing from '@pantheons/standing';
import * as support from '@pantheons/support';
import * as vetting from '@pantheons/vetting';
import * as work from '@pantheons/work';

const ALL_COMMANDS: readonly AnyCommandDefinition[] = [
  comms, content, delivery, iam, labs, ledger, ops, pay, platform,
  profile, quality, record, staffing, standing, support, vetting, work,
].flatMap((m) => (m as { commands?: readonly AnyCommandDefinition[] }).commands ?? []);

/**
 * The ONLY commands allowed to say `idempotency: 'handler'`, each because it carries a stronger module-local
 * natural key than a `platform.idempotency_keys` claim would give it. A unique index or a derived primary key
 * qualifies; "the handler reads the key somewhere" does not.
 *
 * Adding a row here is a deliberate, reviewed act. That is the whole point: the eleven dead inputs were not a
 * decision anybody made, they were eleven omissions, and an omission must not be able to look like this list.
 */
const HANDLER_OWNED: Readonly<Record<string, string>> = {
  'work.ImportItems':
    'uq_item_imports__idem (lab_org_id, idempotency_key) + findImportByKey. Tenant-scoped, which a user-scoped ' +
    'platform claim is not, and its column admits 1–200 characters where ck_idempotency_keys__key wants >= 8.',
  'work.SubmitBrief':
    'uq_submissions__idem (idempotency_key) + findSubmissionByIdempotencyKey. Also contractual: submitOutput ' +
    'carries a `replayed` boolean, and a kernel claim replays the FIRST response (26 §3.3) in which it is false, ' +
    'so the flag could never be true again. The index has no 24-hour TTL either.',
  'work.ResubmitBrief': 'Same handler and the same uq_submissions__idem guard as work.SubmitBrief.',
  'work.ReportProblem':
    'uq_problem_reports__idempotency_key + findReportByKey, and the same `replayed` output flag as SubmitBrief.',
};

describe('every declared idempotencyKey is honoured (26 §4.9 item 3)', () => {
  it('finds the command registries of all seventeen modules', () => {
    // A module whose registry stopped being exported would make every assertion below vacuously pass.
    expect(ALL_COMMANDS.length).toBeGreaterThan(300);
  });

  const declaring = (): readonly AnyCommandDefinition[] => ALL_COMMANDS.filter((c) => c.declaresIdempotencyKey);

  it('some commands declare one, so these assertions are not vacuous', () => {
    expect(declaring().length).toBeGreaterThan(10);
  });

  it('no command declares an idempotencyKey that nothing honours', () => {
    const dead = declaring()
      .filter((c) => c.idempotency === 'handler' && HANDLER_OWNED[c.name] === undefined)
      .map((c) => c.name);
    expect(dead, 'these opt out of the kernel claim but are not on the HANDLER_OWNED list in this file').toEqual([]);
  });

  it('the handler-owned list is closed: every entry is a real command that still opts out', () => {
    const byName = new Map(ALL_COMMANDS.map((c) => [c.name, c]));
    for (const name of Object.keys(HANDLER_OWNED)) {
      const command = byName.get(name);
      expect(command, `${name} is on the handler-owned list but is not a registered command`).toBeDefined();
      expect(command?.idempotency, `${name} is on the handler-owned list but no longer opts out — remove the row`).toBe('handler');
      expect(command?.declaresIdempotencyKey, `${name} is on the handler-owned list but declares no idempotencyKey`).toBe(true);
    }
  });

  it('a command that does NOT declare a key never claims one', () => {
    // `executeCommand` keys off the parsed input, so a command with no declared key cannot reach the claim.
    const claiming = ALL_COMMANDS.filter((c) => !c.declaresIdempotencyKey && c.idempotency === 'handler').map((c) => c.name);
    expect(claiming, 'these declare no idempotencyKey, so the disposition says nothing and should be dropped').toEqual([]);
  });

  /**
   * The declared format, against its authority: 26 §2.2 defines the column as
   * `key text check (char_length(key) between 8 and 255)` — text, not uuid. A schema that accepts a key the table
   * refuses aborts the transaction on the check (`25P02`, reaching the caller as `<MODULE>.INTERNAL`); a schema
   * that refuses a key the table accepts narrows a published contract, which already bit the seeder.
   */
  describe('declared format matches platform.idempotency_keys (26 §2.2)', () => {
    const SHORTEST = 'x'.repeat(IDEMPOTENCY_KEY_MIN_LENGTH);
    const TOO_LONG = 'x'.repeat(IDEMPOTENCY_KEY_MAX_LENGTH + 1);

    const accepts = (command: AnyCommandDefinition, key: string): boolean => {
      // Only the key is under test, so a failure anywhere else in the input is not a verdict on it.
      const parsed = command.input.safeParse({ idempotencyKey: key });
      if (parsed.success) return true;
      return !parsed.error.issues.some((i) => i.path[0] === 'idempotencyKey');
    };

    it('no command accepts a key longer than the column allows', () => {
      const tooLax = declaring().filter((c) => c.idempotency !== 'handler' && accepts(c, TOO_LONG)).map((c) => c.name);
      expect(tooLax, `these accept ${IDEMPOTENCY_KEY_MAX_LENGTH + 1} characters; ck_idempotency_keys__key stops at ${IDEMPOTENCY_KEY_MAX_LENGTH}`).toEqual([]);
    });

    it('no kernel-claimed command accepts a key shorter than the column allows', () => {
      const tooShort = declaring()
        .filter((c) => c.idempotency !== 'handler' && accepts(c, 'x'.repeat(IDEMPOTENCY_KEY_MIN_LENGTH - 1)))
        .map((c) => c.name);
      expect(tooShort, `these accept fewer than ${IDEMPOTENCY_KEY_MIN_LENGTH} characters, which ck_idempotency_keys__key refuses — the claim would abort the transaction with 25P02`).toEqual([]);
    });

    /**
     * Reported, not enforced. Several commands declare `z.uuid()`, which is NARROWER than 26 §2.2 and refuses
     * keys the table accepts — `tooling/seed/src/profiles/slice.ts` carries a comment that a readable `seed-…`
     * label is refused by `work.ReserveNextBrief` with `WORK.INPUT_INVALID`. Widening them is safe for callers
     * (a uuid stays valid) but it is a published-contract change across modules other agents own, so it is owed
     * rather than taken here. This test records the list so the debt is visible and shrinking.
     */
    it('records which commands still narrow the contract to a uuid', () => {
      const narrowing = declaring()
        .filter((c) => c.idempotency !== 'handler' && !accepts(c, SHORTEST))
        .map((c) => c.name)
        .sort();
      // These refuse the 8-character minimum the table accepts (a uuid is 36 characters).
      // Shrink this list; never grow it. The bound is the debt ceiling, not an approval.
      // 49 is the count MEASURED on the day this landed, not a target: it is a ratchet that may only fall.
      // (52 before work.SubmitBrief, work.ResubmitBrief and work.ReportProblem moved to their own natural key.)
      expect(narrowing.length, `commands still narrowing the 26 §2.2 contract:\n${narrowing.join('\n')}`).toBeLessThanOrEqual(49);
      expect(narrowing.every((n) => n.includes('.'))).toBe(true);
    });
  });
});
