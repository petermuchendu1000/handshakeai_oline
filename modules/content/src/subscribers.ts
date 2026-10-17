/**
 * 23's event handlers (23 §5.4). Every handler calls one of 23's own commands or revalidates cache tags; none
 * writes SQL itself, and each runs in its own transaction as `systemActor('content.on_…')` with
 * `platform.claim_consumer_receipt` first, so a redelivery is a no-op.
 *
 * Note what is deliberately absent: `content.consent.revoked` has no consumer in 19 or 25 — revocation is
 * read-time only (23 §5.3 note, Q-CNT-13), and 23 itself withdraws the dependent versions inside `RevokeConsent`.
 */
import { auditRecordFor, executeCommand, ok, subscribe, toUuid, type AnyCommandDefinition, type CommandEnvironment, type Result } from '@pantheons/kernel';
import { LabsEngagementClosed, LabsEngagementOpened } from '@pantheons/contracts/labs';
import { LedgerMetricRestated, LedgerQuarterPublished } from '@pantheons/contracts/ledger';
import { OpsCommitmentClaimabilityChanged } from '@pantheons/contracts/ops';
import { QualityAgreementComputed } from '@pantheons/contracts/quality';
import { CacheCommitmentClaimability } from './commands/engagement';
import { listStaleCeilingVersions } from './infra/benchmarks-repo';
import { sql } from './infra/sql';
import { revalidate } from './infra/runtime';

const OPTS = { version: 1, ordered: false, maxAttempts: 10 } as const;

async function run(def: AnyCommandDefinition, env: CommandEnvironment, input: unknown): Promise<Result<void>> {
  const r = await executeCommand(def as never, env, input);
  return r.ok ? ok(undefined) : r;
}

/**
 * `ops.commitment.claimability_changed` → update the cached claimability of every gate of that commitment, emit
 * `content.copy_gate.changed` for the gates whose variant moved, and revalidate their tags. Only `claimed`
 * switches a gate to live (35 R-116); anything else, including an unreadable status, stays pre-live.
 */
export const onClaimabilityChanged = subscribe<typeof OpsCommitmentClaimabilityChanged, CommandEnvironment>(
  OpsCommitmentClaimabilityChanged, 'content.on_claimability_changed', OPTS,
  async (env, event) => {
    // 25 §5.3 is normative for this payload and `ops/commands/register.ts` emits exactly it: `commitment_code`,
    // `from`, `to`, `event_kind`, all four required. Reading `commitment_id`/`code` and `claimability`/`status`
    // FIRST is what made every event fail the C-code test below, so no gate ever left its pre-live variant; those
    // spellings are now gone rather than left as fallbacks, because no producer has ever sent them — a fallback to
    // a key nobody emits reads as a contract to the next person and is just dead code.
    const code = String(event.payload['commitment_code'] ?? '');
    const claimability = String(event.payload['to'] ?? 'unknown');
    if (!/^C([1-9]|1[0-9]|2[0-2])$/.test(code)) return ok(undefined);
    const known = ['not_claimable', 'claimable', 'claimed', 'revoked', 'unknown'];
    return run(CacheCommitmentClaimability as unknown as AnyCommandDefinition, env, {
      commitmentId: code,
      claimability: known.includes(claimability) ? claimability : 'unknown',
      asOf: null,
    });
  },
);

/** `ledger.quarter.published` → revalidate pages embedding the published metric keys and the footer strip (§4.3). */
export const onQuarterPublished = subscribe<typeof LedgerQuarterPublished, CommandEnvironment>(
  LedgerQuarterPublished, 'content.on_quarter_published', OPTS,
  async (env) => {
    await revalidate([...(await routesEmbeddingAnyMetric(env)), 'ledger:footer-strip', 'ledger:quarter']);
    return ok(undefined);
  },
);

/** `ledger.metric.restated` → revalidate the pages using that metric; 20's restatement marker renders there. */
export const onMetricRestated = subscribe<typeof LedgerMetricRestated, CommandEnvironment>(
  LedgerMetricRestated, 'content.on_metric_restated', OPTS,
  async (env, event) => {
    const key = String(event.payload['metric_key'] ?? '');
    const tags = key === '' ? [] : [`ledger:${key}`, ...(await routesEmbeddingMetric(env, key))];
    await revalidate([...tags, 'ledger:footer-strip']);
    return ok(undefined);
  },
);

/**
 * `labs.engagement.opened` / `.closed` → revalidate the field pages and hubs that show brief chips (M-03, M-02;
 * 23 §5.4). 13's `labs.engagement.opened` names `field_ids` (plural, an array); reading `field_id` matched
 * nothing, so the `route:` tag of every published document in the field was left stale and only the
 * field-independent list tags were revalidated. `labs.engagement.closed` names no field at all (13's payload is
 * `engagement_id`, `close_reason`), so that handler keeps the one key it already read and still revalidates only
 * the field-independent tags; reading `field_ids` there too would only add a second key 13 never sends
 * (`arch:graph` `payload-key-is-declared-by-the-owner`). Reported, not guessed: 23 §5.4 asks for the field pages
 * on both events, and the fix is 13 adding `field_ids` to `.closed`, or 23 resolving them from the engagement.
 */
export const onEngagementOpened = subscribe<typeof LabsEngagementOpened, CommandEnvironment>(
  LabsEngagementOpened, 'content.on_engagement_listing_changed', OPTS,
  async (env, event) => revalidateFieldSurfaces(env, event.payload['field_ids'] ?? event.payload['field_id']),
);

export const onEngagementClosed = subscribe<typeof LabsEngagementClosed, CommandEnvironment>(
  LabsEngagementClosed, 'content.on_engagement_listing_closed', OPTS,
  async (env, event) => revalidateFieldSurfaces(env, event.payload['field_id']),
);

/**
 * `quality.agreement.computed` → a draft `expert_ceiling` row citing a superseded snapshot is stale; the data owner
 * is warned through the audit trail (the row itself stays, the publish guard refuses a stale version).
 */
export const onAgreementComputed = subscribe<typeof QualityAgreementComputed, CommandEnvironment>(
  QualityAgreementComputed, 'content.on_agreement_computed', OPTS,
  async (env, event) => {
    const superseded = event.payload['supersedes_snapshot_id'] ?? event.payload['snapshot_id'];
    if (typeof superseded !== 'string') return ok(undefined);
    const stale = await listStaleCeilingVersions(env.tx, [superseded]);
    for (const versionId of stale) {
      await env.audit.recordAudit(env.tx, auditRecordFor(env.actor, {
        action: 'view', objectType: 'benchmark_version', objectId: versionId,
        details: { stale_expert_ceiling: true, snapshot_id: superseded },
      }));
    }
    return ok(undefined);
  },
);

/**
 * The field ids an event names, in database form. 13 sends typed ids (`fld_…`, `00` §10), and
 * `content.documents.field_id` is a uuid column, so each one is converted; a value that is neither a typed id nor
 * a uuid is dropped rather than thrown, because a consumer that throws retries to the dead letter (26 §4.1).
 */
function fieldUuids(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : [value];
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v !== 'string' || v === '') continue;
    try {
      out.push(toUuid(v));
    } catch {
      continue;
    }
  }
  return [...new Set(out)];
}

async function revalidateFieldSurfaces(env: CommandEnvironment, fieldIds: unknown): Promise<Result<void>> {
  const tags = ['list:field_page', 'sitemap', 'list:guide', 'list:story'];
  const ids = fieldUuids(fieldIds);
  if (ids.length > 0) {
    const s = sql(env.tx);
    const rows = await s<{ route: string }[]>`
      select route from content.documents
       where status = 'published' and field_id = any (${ids}::uuid[])`;
    tags.push(...rows.map((r) => `route:${r.route}`));
  }
  await revalidate(tags);
  return ok(undefined);
}

async function routesEmbeddingAnyMetric(env: CommandEnvironment): Promise<string[]> {
  const s = sql(env.tx);
  const rows = await s<{ route: string }[]>`
    select distinct d.route
      from content.documents d
      join content.document_versions v on v.id = d.current_version_id
     where d.status = 'published' and cardinality(v.ledger_metric_keys) > 0`;
  return rows.map((r) => `route:${r.route}`);
}

async function routesEmbeddingMetric(env: CommandEnvironment, key: string): Promise<string[]> {
  const s = sql(env.tx);
  const rows = await s<{ route: string }[]>`
    select distinct d.route
      from content.documents d
      join content.document_versions v on v.id = d.current_version_id
     where d.status = 'published' and ${key} = any (v.ledger_metric_keys)`;
  return rows.map((r) => `route:${r.route}`);
}

export const subscribers = [
  onClaimabilityChanged,
  onQuarterPublished,
  onMetricRestated,
  onEngagementOpened,
  onEngagementClosed,
  onAgreementComputed,
] as const;
