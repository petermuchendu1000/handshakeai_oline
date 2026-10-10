/**
 * Search (26 §4.10) and consent-gated analytics (26 §4.11).
 *
 * Search runs under the caller's RLS: `platform.search_documents` has a policy per visibility, so a query needs
 * no tenant filter of its own and cannot leak a document the actor may not see (§4.10 item 2). Indexing is the
 * synchronous kernel command owning modules call (`IndexDocument`, 35 R-026, R-035) — Platform subscribes to
 * nothing for it.
 *
 * Analytics: `TrackEvent` validates the name and properties against the registry in `domain/analytics.ts`
 * (C9 refusal list) and then writes as `app_system`; consent is appended, never updated.
 */
import { ok, type DbTransaction, type Instant, type Result } from '@pantheons/kernel';
import { atReq, guarded, num, sql } from './db';

export interface SearchHit {
  docType: string;
  title: string;
  urlPath: string;
  snippet: string;
  rank: number;
}

/**
 * `websearch_to_tsquery` ranked by `ts_rank_cd`, with a `similarity(title, q)` boost from pg_trgm for typos
 * (26 §4.10 item 2). `ts_headline` gives the snippet.
 */
export async function search(tx: DbTransaction, input: { q: string; docType: string | null; limit: number }): Promise<{ results: SearchHit[]; total: number }> {
  const rows = await sql(tx).unsafe<{ doc_type: string; title: string; url_path: string; snippet: string; rank: number }[]>(
    `with q as (select websearch_to_tsquery('english', $1) as tsq)
     select d.doc_type, d.title, d.url_path,
            ts_headline('english', d.body_text, q.tsq, 'MaxFragments=1,MaxWords=28,MinWords=10') as snippet,
            (ts_rank_cd(d.tsv, q.tsq) + extensions.similarity(d.title, $1) * 0.4)::float8 as rank
       from platform.search_documents d, q
      where ($2::text is null or d.doc_type = $2::text)
        and (d.tsv @@ q.tsq or extensions.similarity(d.title, $1) > 0.3)
      order by rank desc, d.published_at desc
      limit $3`,
    [input.q, input.docType, input.limit],
  );
  return {
    results: rows.map((r) => ({ docType: r.doc_type, title: r.title, urlPath: r.url_path, snippet: r.snippet, rank: r.rank })),
    total: rows.length,
  };
}

/** The three S-06 suggestions, from the tokens of the missing path (26 §4.10 item 3). */
export async function suggestForTokens(tx: DbTransaction, tokens: readonly string[]): Promise<{ title: string; urlPath: string }[]> {
  if (tokens.length === 0) return [];
  const rows = await sql(tx).unsafe<{ title: string; url_path: string }[]>(
    `select d.title, d.url_path
       from platform.search_documents d
      where d.tsv @@ websearch_to_tsquery('english', $1)
      order by ts_rank_cd(d.tsv, websearch_to_tsquery('english', $1)) desc
      limit 3`,
    [tokens.join(' or ')],
  );
  return rows.map((r) => ({ title: r.title, urlPath: r.url_path }));
}

/** IndexDocument (26 §4.10 item 1). A stale write (lower `source_version`) is ignored. */
export async function indexDocument(
  writer: DbTransaction,
  input: {
    docType: string;
    sourceModule: string;
    sourceType: string;
    sourceId: string;
    sourceVersion: number;
    visibility: string;
    labOrgId: string | null;
    requiredPermission: string | null;
    locale: string;
    title: string;
    bodyText: string;
    urlPath: string;
    fieldIds: readonly string[];
    tags: readonly string[];
  },
): Promise<Result<{ indexed: boolean }>> {
  const r = await guarded(writer, (s) => s<{ id: string }[]>`
    insert into platform.search_documents
      (doc_type, source_module, source_type, source_id, source_version, visibility, lab_org_id, required_permission,
       locale, title, body_text, url_path, field_ids, tags)
    values (${input.docType}, ${input.sourceModule}, ${input.sourceType}, ${input.sourceId}, ${input.sourceVersion},
            ${input.visibility}, ${input.labOrgId}::uuid, ${input.requiredPermission}, ${input.locale},
            ${input.title}, ${input.bodyText}, ${input.urlPath},
            ${[...input.fieldIds] as string[]}::uuid[], ${[...input.tags] as string[]})
    on conflict (source_module, source_type, source_id, locale) do update
      set doc_type = excluded.doc_type, source_version = excluded.source_version, visibility = excluded.visibility,
          lab_org_id = excluded.lab_org_id, required_permission = excluded.required_permission,
          title = excluded.title, body_text = excluded.body_text, url_path = excluded.url_path,
          field_ids = excluded.field_ids, tags = excluded.tags, published_at = now()
      where platform.search_documents.source_version <= excluded.source_version
    returning id`);
  if (!r.ok) return r;
  return ok({ indexed: r.value.length > 0 });
}

export async function removeDocument(
  writer: DbTransaction,
  input: { sourceModule: string; sourceType: string; sourceId: string; locale: string | null },
): Promise<Result<{ removed: number }>> {
  const r = await guarded(writer, (s) => s.unsafe<{ id: string }[]>(
    `delete from platform.search_documents
      where source_module = $1 and source_type = $2 and source_id = $3::uuid and ($4::text is null or locale = $4::text)
     returning id`,
    [input.sourceModule, input.sourceType, input.sourceId, input.locale],
  ));
  if (!r.ok) return r;
  return ok({ removed: r.value.length });
}

export async function recordConsent(
  system: DbTransaction,
  input: { subjectSha256: string; surface: string; state: string; gpcSignal: boolean; policyDocumentVersionId: string | null; expiresAt: Instant | null },
): Promise<Result<{ consentId: string }>> {
  const r = await guarded(system, (s) => s<{ id: string }[]>`
    insert into platform.analytics_consents
      (subject_sha256, surface, state, gpc_signal, policy_document_version_id, expires_at)
    values (${input.subjectSha256}, ${input.surface}, ${input.state}, ${input.gpcSignal},
            ${input.policyDocumentVersionId}::uuid, ${input.expiresAt}::timestamptz)
    returning id`);
  if (!r.ok) return r;
  return ok({ consentId: r.value[0]?.id ?? '' });
}

export async function currentConsents(
  tx: DbTransaction,
  subjectSha256: string,
): Promise<{ surface: 'marketing' | 'app' | 'labs' | 'ops'; state: 'granted' | 'denied' | 'withdrawn'; gpcSignal: boolean; expiresAt: Instant | null; recordedAt: Instant }[]> {
  const rows = await sql(tx)<{ surface: 'marketing' | 'app' | 'labs' | 'ops'; state: 'granted' | 'denied' | 'withdrawn'; gpc_signal: boolean; expires_at: Date | null; recorded_at: Date }[]>`
    select distinct on (surface) surface, state, gpc_signal, expires_at, recorded_at
      from platform.analytics_consents where subject_sha256 = ${subjectSha256}
     order by surface, recorded_at desc`;
  return rows.map((r) => ({
    surface: r.surface,
    state: r.state,
    gpcSignal: r.gpc_signal,
    expiresAt: r.expires_at === null ? null : atReq(r.expires_at),
    recordedAt: atReq(r.recorded_at),
  }));
}

/** Granted consent for one surface, not withdrawn and not expired (26 §4.11 item 1). */
export async function hasConsent(tx: DbTransaction, subjectSha256: string, surface: string): Promise<boolean> {
  const rows = await sql(tx)<{ state: string; expires_at: Date | null }[]>`
    select state, expires_at from platform.analytics_consents
     where subject_sha256 = ${subjectSha256} and surface = ${surface}
     order by recorded_at desc limit 1`;
  const row = rows[0];
  if (!row || row.state !== 'granted') return false;
  return row.expires_at === null || row.expires_at.getTime() > Date.now();
}

export async function bufferEvent(
  system: DbTransaction,
  input: { name: string; pageId: string | null; surface: string; distinctSha256: string | null; isAggregateOnly: boolean; properties: Record<string, unknown> },
): Promise<Result<{ eventId: string }>> {
  const s0 = sql(system);
  const r = await guarded(system, (s) => s<{ id: string }[]>`
    insert into platform.analytics_events (name, page_id, surface, distinct_sha256, is_aggregate_only, properties)
    values (${input.name}, ${input.pageId}, ${input.surface}, ${input.distinctSha256}, ${input.isAggregateOnly},
            ${s0.json(input.properties as never)})
    returning id`);
  if (!r.ok) return r;
  return ok({ eventId: r.value[0]?.id ?? '' });
}

export async function unforwardedEvents(
  system: DbTransaction,
  limit: number,
): Promise<{ eventId: string; name: string; pageId: string | null; surface: string; distinctSha256: string | null; isAggregateOnly: boolean; properties: Record<string, unknown>; occurredAt: Instant }[]> {
  const rows = await sql(system)<{ id: string; name: string; page_id: string | null; surface: string; distinct_sha256: string | null; is_aggregate_only: boolean; properties: Record<string, unknown>; occurred_at: Date }[]>`
    select id, name, page_id, surface, distinct_sha256, is_aggregate_only, properties, occurred_at
      from platform.analytics_events where forwarded_at is null order by occurred_at limit ${limit}`;
  return rows.map((r) => ({
    eventId: r.id,
    name: r.name,
    pageId: r.page_id,
    surface: r.surface,
    distinctSha256: r.distinct_sha256,
    isAggregateOnly: r.is_aggregate_only,
    properties: r.properties,
    occurredAt: atReq(r.occurred_at),
  }));
}

export async function markForwarded(system: DbTransaction, eventIds: readonly string[]): Promise<number> {
  if (eventIds.length === 0) return 0;
  const rows = await sql(system)<{ id: string }[]>`
    update platform.analytics_events set forwarded_at = now(), forward_attempts = forward_attempts + 1
     where id = any (${[...eventIds] as string[]}::uuid[]) and forwarded_at is null returning id`;
  return rows.length;
}

/** On `iam.account_deletion.completed` (26 §4.11 item 5): erase the subject's consent and buffered events. */
export async function eraseAnalyticsSubject(retention: DbTransaction, subjectSha256: string): Promise<{ consents: number; events: number }> {
  const consents = await sql(retention)<{ id: string }[]>`delete from platform.analytics_consents where subject_sha256 = ${subjectSha256} returning id`;
  const events = await sql(retention)<{ id: string }[]>`delete from platform.analytics_events where distinct_sha256 = ${subjectSha256} returning id`;
  return { consents: consents.length, events: events.length };
}

export async function slosLatest(tx: DbTransaction): Promise<{ sloId: string; windowStart: Instant; sliValue: string; targetValue: string; met: boolean }[]> {
  const rows = await sql(tx)<{ slo_id: string; window_start: Date; sli_value: string; target_value: string; met: boolean }[]>`
    select distinct on (slo_id) slo_id, window_start, sli_value::text as sli_value, target_value::text as target_value, met
      from platform.slo_measurements order by slo_id, window_start desc`;
  return rows.map((r) => ({ sloId: r.slo_id, windowStart: atReq(r.window_start), sliValue: r.sli_value, targetValue: r.target_value, met: r.met }));
}

export async function appendSloMeasurement(
  writer: DbTransaction,
  input: { sloId: string; windowStart: Instant; windowEnd: Instant; sliValue: string; targetValue: string; met: boolean; sampleCount: number },
): Promise<Result<void>> {
  const r = await guarded(writer, (s) => s`
    insert into platform.slo_measurements (slo_id, window_start, window_end, sli_value, target_value, met, sample_count)
    values (${input.sloId}, ${input.windowStart}::timestamptz, ${input.windowEnd}::timestamptz,
            ${input.sliValue}::numeric, ${input.targetValue}::numeric, ${input.met}, ${input.sampleCount})
    on conflict (slo_id, window_start) do nothing`);
  if (!r.ok) return r;
  return ok(undefined);
}

/** The H3 inputs of `GetOpsHealth` (26 §5.2, 35 R-147). */
export async function opsHealthCounts(tx: DbTransaction): Promise<{ relayLagSeconds: number; pendingOutboxCount: number; deadLetterCount: number; failingConsumerCount: number }> {
  const rows = await sql(tx)<{ relay_lag_seconds: number; pending: bigint; dead: bigint; failing: bigint }[]>`
    select coalesce(extract(epoch from now() - min(p.available_at))::int, 0) as relay_lag_seconds,
           (select count(*) from platform.outbox_pending)::bigint as pending,
           (select count(*) from platform.consumer_receipts where status = 'dead')::bigint as dead,
           (select count(*) from platform.consumer_receipts where status = 'failing')::bigint as failing
      from platform.outbox_pending p`;
  const row = rows[0];
  return {
    relayLagSeconds: num(row?.relay_lag_seconds),
    pendingOutboxCount: num(row?.pending),
    deadLetterCount: num(row?.dead),
    failingConsumerCount: num(row?.failing),
  };
}

export async function criticalScheduleStates(tx: DbTransaction): Promise<{ jobName: string; isEnabled: boolean; graceSeconds: number; lastSucceededAt: Instant | null; withinGrace: boolean }[]> {
  const rows = await sql(tx)<{ job_name: string; is_enabled: boolean; grace_seconds: number; last_succeeded_at: Date | null; within_grace: boolean }[]>`
    select s.job_name, s.is_enabled, s.grace_seconds, s.last_succeeded_at,
           (s.last_succeeded_at is not null and s.last_succeeded_at > now() - make_interval(secs => s.grace_seconds)) as within_grace
      from platform.schedules s where s.is_commitment_critical order by s.job_name`;
  return rows.map((r) => ({
    jobName: r.job_name,
    isEnabled: r.is_enabled,
    graceSeconds: r.grace_seconds,
    lastSucceededAt: r.last_succeeded_at === null ? null : atReq(r.last_succeeded_at),
    withinGrace: r.within_grace,
  }));
}

export async function listJobRuns(
  tx: DbTransaction,
  input: { jobName: string | null; status: string | null; limit: number },
): Promise<{ runId: string; jobName: string; triggerKind: string; status: string; attempt: number; startedAt: Instant; finishedAt: Instant | null; durationMs: number | null; errorCode: string | null; errorRef: string | null }[]> {
  const rows = await sql(tx).unsafe<{ id: string; job_name: string; trigger_kind: string; status: string; attempt: number; started_at: Date; finished_at: Date | null; duration_ms: number | null; error_code: string | null; error_ref: string | null }[]>(
    `select id, job_name, trigger_kind, status, attempt, started_at, finished_at, duration_ms, error_code, error_ref
       from platform.job_runs
      where ($1::text is null or job_name = $1::text) and ($2::text is null or status = $2::text)
      order by started_at desc limit $3`,
    [input.jobName, input.status, input.limit],
  );
  return rows.map((r) => ({
    runId: r.id,
    jobName: r.job_name,
    triggerKind: r.trigger_kind,
    status: r.status,
    attempt: r.attempt,
    startedAt: atReq(r.started_at),
    finishedAt: r.finished_at === null ? null : atReq(r.finished_at),
    durationMs: r.duration_ms,
    errorCode: r.error_code,
    errorRef: r.error_ref,
  }));
}

export async function listDeadLetters(
  tx: DbTransaction,
  limit: number,
): Promise<{ receiptId: string; consumer: string; eventId: string; status: 'failing' | 'processed' | 'dead' | 'replay_requested'; attempts: number; lastErrorCode: string | null; firstFailedAt: Instant | null }[]> {
  const rows = await sql(tx)<{ id: string; consumer: string; event_id: string; status: 'failing' | 'processed' | 'dead' | 'replay_requested'; attempts: number; last_error_code: string | null; first_failed_at: Date | null }[]>`
    select id, consumer, event_id, status, attempts, last_error_code, first_failed_at
      from platform.consumer_receipts where status in ('failing', 'dead')
     order by coalesce(first_failed_at, created_at) desc limit ${limit}`;
  return rows.map((r) => ({
    receiptId: r.id,
    consumer: r.consumer,
    eventId: r.event_id,
    status: r.status,
    attempts: r.attempts,
    lastErrorCode: r.last_error_code,
    firstFailedAt: r.first_failed_at === null ? null : atReq(r.first_failed_at),
  }));
}
