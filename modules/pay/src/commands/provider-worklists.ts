/**
 * The work lists pay's provider-calling jobs drive (17 §4.5, §4.12, §7). Each is a DB-only system command in one
 * short transaction; the flow in `flows/job-flows.ts` then makes the provider calls **outside** any transaction and
 * applies each answer through its own command (00 §10, 26 §4.6). Keeping the list and the call apart is the whole
 * point: an HTTP round trip to Stripe, Wise or the ECB must never sit inside an open Postgres transaction.
 *
 * Due-ness is judged against `ctx.now`, never the database clock (00 §7.2).
 */
import { defineCommand, formatTypedId, isSystem, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { q, type Tx } from '../infra/db';
import { guarded } from './_shared';

const uuid = z.uuid();
const sys = (job: string) => (actor: Parameters<typeof isSystem>[0]) => isSystem(actor, job) || isSystem(actor);

export const attemptWork = z.object({
  payoutAttemptId: uuid,
  providerAccountId: uuid,
  idempotencyKey: z.string(),
  ourReference: z.string(),
  /** The run's typed id: Stripe's `transfer_group`, Wise's batch reference. */
  group: z.string(),
  providerPayeeRef: z.string().nullable(),
  providerTransferRef: z.string().nullable(),
  destinationCurrency: z.string(),
});
export type AttemptWork = z.infer<typeof attemptWork>;

const ATTEMPT_COLUMNS = `select a.id, a.provider_account_id, a.idempotency_key, a.our_reference, a.provider_transfer_ref,
         i.pay_run_id, coalesce(nullif(i.destination_currency, ''), a.currency) as destination_currency, m.provider_payee_ref
    from pay.payout_attempts a
    join pay.pay_run_items i on i.id = a.pay_run_item_id
    left join pay.payout_methods m on m.id = i.payout_method_id`;

interface AttemptRaw {
  id: string;
  provider_account_id: string;
  idempotency_key: string;
  our_reference: string;
  provider_transfer_ref: string | null;
  pay_run_id: string;
  destination_currency: string;
  provider_payee_ref: string | null;
}

async function attemptWorkList(tx: Tx, predicate: string, params: readonly unknown[]): Promise<AttemptWork[]> {
  const rows = await q(tx).unsafe<AttemptRaw[]>(`${ATTEMPT_COLUMNS} where ${predicate} order by a.created_at limit 200`, params as never[]);
  return rows.map((r) => ({
    payoutAttemptId: r.id,
    providerAccountId: r.provider_account_id,
    idempotencyKey: r.idempotency_key,
    ourReference: r.our_reference,
    group: formatTypedId('run', r.pay_run_id),
    providerPayeeRef: r.provider_payee_ref,
    providerTransferRef: r.provider_transfer_ref,
    destinationCurrency: r.destination_currency.trim(),
  }));
}

function attemptList(name: string, job: string, predicate: string) {
  return defineCommand({
    name,
    input: z.object({}),
    output: z.object({ due: z.number().int(), attempts: z.array(attemptWork) }),
    consequential: false,
    authorize: sys(job),
    handler: (ctx) =>
      guarded<{ due: number; attempts: AttemptWork[] }>(async () => {
        const attempts = await attemptWorkList(ctx.tx, predicate, [ctx.now]);
        return ok({ due: attempts.length, attempts });
      }),
  });
}

/** Attempts the rail has not been asked about yet, or whose retry is due (17 §4.5). */
export const ListDuePayoutAttempts = attemptList(
  'pay.ListDuePayoutAttempts',
  'pay.execute_due_attempts',
  `(a.status = 'created' and a.created_at < $1::timestamptz - interval '10 minutes')
     or (a.status = 'failed' and a.next_retry_at is not null and a.next_retry_at <= $1::timestamptz)`,
);

/** Attempts in flight, for a status poll (the webhook is the fast path; this is the backstop). */
export const ListPayoutsToPoll = attemptList(
  'pay.ListPayoutsToPoll',
  'pay.poll_payouts',
  `a.status in ('submitted', 'in_transit') and a.provider_transfer_ref is not null and a.submitted_at <= $1::timestamptz`,
);

/** Attempts whose outcome the rail never confirmed: looked up by reference, never re-sent (17 §4.5). */
export const ListUnknownPayouts = attemptList(
  'pay.ListUnknownPayouts',
  'pay.resolve_unknown_payouts',
  `a.status = 'unknown' or (a.status = 'submitting' and a.updated_at < $1::timestamptz - interval '10 minutes')`,
);

export const payeeWork = z.object({ payoutMethodId: uuid, providerAccountId: uuid, providerPayeeRef: z.string() });
export type PayeeWork = z.infer<typeof payeeWork>;

/** Payout methods whose provider status is still moving (`pending_setup`, `verifying`, `needs_attention`). */
export const ListPayeesToSync = defineCommand({
  name: 'pay.ListPayeesToSync',
  input: z.object({}),
  output: z.object({ due: z.number().int(), methods: z.array(payeeWork) }),
  consequential: false,
  authorize: sys('pay.sync_payee_status'),
  handler: (ctx) =>
    guarded<{ due: number; methods: PayeeWork[] }>(async () => {
      const rows = await q(ctx.tx)<{ id: string; provider_account_id: string; provider_payee_ref: string }[]>`
        select id, provider_account_id, provider_payee_ref from pay.payout_methods
         where status in ('pending_setup', 'verifying', 'needs_attention') and provider_payee_ref is not null
         order by changed_at limit 200`;
      const methods = rows.map((r) => ({ payoutMethodId: r.id, providerAccountId: r.provider_account_id, providerPayeeRef: r.provider_payee_ref }));
      return ok({ due: methods.length, methods });
    }),
});

/** The provider accounts to reconcile, and the window to ask each one for (17 §4.12). */
export const ListProviderAccountsToReconcile = defineCommand({
  name: 'pay.ListProviderAccountsToReconcile',
  input: z.object({}),
  output: z.object({ due: z.number().int(), accounts: z.array(z.object({ providerAccountId: uuid, currency: z.string() })) }),
  consequential: false,
  authorize: sys('pay.reconcile_provider_accounts'),
  handler: (ctx) =>
    guarded<{ due: number; accounts: { providerAccountId: string; currency: string }[] }>(async () => {
      const rows = await q(ctx.tx)<{ id: string; currency: string }[]>`select id, currency from pay.provider_accounts order by created_at`;
      const accounts = rows.map((r) => ({ providerAccountId: r.id, currency: r.currency.trim() }));
      return ok({ due: accounts.length, accounts });
    }),
});

/** The currency pairs worth a reference rate: every rail that pays out in a currency it does not fund from. */
export const ListFxPairsToSnapshot = defineCommand({
  name: 'pay.ListFxPairsToSnapshot',
  input: z.object({}),
  output: z.object({ due: z.number().int(), pairs: z.array(z.object({ base: z.string(), quote: z.string() })) }),
  consequential: false,
  authorize: sys('pay.snapshot_fx_rates'),
  handler: (ctx) =>
    guarded<{ due: number; pairs: { base: string; quote: string }[] }>(async () => {
      const rows = await q(ctx.tx)<{ base: string; quote: string }[]>`
        select distinct source_currency as base, payout_currency as quote from pay.pay_rails
         where status in ('active', 'degraded') and source_currency <> payout_currency order by 1, 2`;
      const pairs = rows.map((r) => ({ base: r.base.trim(), quote: r.quote.trim() }));
      return ok({ due: pairs.length, pairs });
    }),
});
