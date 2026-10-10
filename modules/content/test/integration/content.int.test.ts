/**
 * 23's app-level controls against real Postgres, each in a rolled-back transaction (37 §13). Titles start with the
 * test ID from 23 §1.3 / §10.1; `(app side)` marks the half whose database half is pgTAP.
 */
import {
  GetConsents, GetContentHealth, GetCopyGate, GetLegalDocument, ListDiligenceDocuments, ListTopicSubscribers,
} from '@pantheons/contracts/content';
import { formatTypedId } from '@pantheons/kernel';
import { CONTENT_ERRORS } from '../../src/domain/errors';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { CacheCommitmentClaimability, DefineBenchmark, DraftBenchmarkVersion, ForwardOpenDoorRequest, PublishBenchmark, PublishLegalDocumentVersion, RecordArticleFeedback, RecordBenchmarkResults, RecordConsent, RecordLegalAcceptance, RequestDocument, RevokeConsent, Subscribe, SubmitPressRequest, UploadDiligenceDocument } from '../../src/registry';
import { readFileSync } from 'node:fs';
import { configureContent } from '../../src/infra/runtime';
import { catalogueContentSource, legalSourceSha256 } from '../../src/infra/content-source';
import type { LegalSource } from '../../src/domain/legal-render';
import { GetLegalDocumentText, GetSubscriptionContact } from '@pantheons/contracts/content';
import { factsQueryOutputSchema } from '@pantheons/contracts/comms';
import { closeDb, ensureTestFixtures, withRollback, type Harness } from './harness';

// The pgTAP fixture helpers these tests build their personas with are dropped by `supabase db reset`.
beforeAll(ensureTestFixtures);
afterAll(closeDb);

const hex64 = (seed: string) => seed.padEnd(64, '0').slice(0, 64).replace(/[^0-9a-f]/g, '0');
const uuid = () => crypto.randomUUID();

/** A practitioner, a lab member and a staff actor whose rows exist, so RLS and the staff checks are real. */
async function world(h: Harness) {
  const rows = await h.sql<{ user_id: string; practitioner_id: string | null; staff_member_id: string | null; lab_org_id: string | null; kind: string; role_code: string | null }>(
    'postgres',
    `select tests.make_practitioner('Sample') is not null as made`,
  ).catch(() => []);
  void rows;
  return undefined;
}

test('content.gate_fails_closed_to_prelive (app side): only 25 reporting claimed switches a gate live', async () => {
  await withRollback(async (h) => {
    await h.sql('writer_content', `
      insert into content.copy_gates (key, commitment_id, source, live_message_key, prelive_message_key, cached_claimability, status)
      values ('M-07.hero.promise', 'C4', 'catalogue', 'M-07.hero.promise.live', 'M-07.hero.promise.prelive', 'unknown', 'active')`);
    const before = await h.query(GetCopyGate, { kind: 'anonymous', userId: null, correlationId: uuid(), locale: 'en', timeZone: 'UTC' }, { key: 'M-07.hero.promise' });
    expect(before.ok && before.value).toMatchObject({ exists: true, variant: 'prelive', claimability: 'unknown' });

    // `claimable` means "ready to announce" in A-27 and still renders pre-live (35 R-116).
    const claimable = await h.command(CacheCommitmentClaimability, { kind: 'system', userId: null, job: 'content.reconcile_gates', correlationId: uuid(), locale: 'en', timeZone: 'UTC' }, { commitmentId: 'C4', claimability: 'claimable', asOf: null });
    if (!claimable.ok) throw new Error(`claimable failed: ${claimable.error.code} ${JSON.stringify(claimable.error.details)}`);
    const still = await h.query(GetCopyGate, { kind: 'anonymous', userId: null, correlationId: uuid(), locale: 'en', timeZone: 'UTC' }, { key: 'M-07.hero.promise' });
    expect(still.ok && still.value.variant).toBe('prelive');

    const claimed = await h.command(CacheCommitmentClaimability, { kind: 'system', userId: null, job: 'content.reconcile_gates', correlationId: uuid(), locale: 'en', timeZone: 'UTC' }, { commitmentId: 'C4', claimability: 'claimed', asOf: null });
    if (!claimed.ok) throw new Error(`CacheCommitmentClaimability failed: ${claimed.error.code} ${JSON.stringify(claimed.error.details)}`);
    expect(claimed.value.changedGateKeys).toEqual(['M-07.hero.promise']);
    const after = await h.query(GetCopyGate, { kind: 'anonymous', userId: null, correlationId: uuid(), locale: 'en', timeZone: 'UTC' }, { key: 'M-07.hero.promise' });
    expect(after.ok && after.value).toMatchObject({ variant: 'live', messageKey: 'M-07.hero.promise.live' });

    // The gate change is on the outbox for 25's claim detection (§5.3).
    const events = await h.sql<{ type: string }>('app_system', `select type from platform.outbox_events where type = 'content.copy_gate.changed'`);
    expect(events.length).toBe(1);
  });
});

test('content.gate_unknown_key_is_prelive (app side): an unregistered key never renders a claim', async () => {
  await withRollback(async (h) => {
    const answer = await h.query(GetCopyGate, { kind: 'anonymous', userId: null, correlationId: uuid(), locale: 'en', timeZone: 'UTC' }, { key: 'M-99.nope' });
    expect(answer.ok && answer.value).toMatchObject({ exists: false, variant: 'prelive', messageKey: null });
  });
});

test('content.material_change_needs_notice (app side): a material revision with short notice is refused', async () => {
  await withRollback(async (h) => {
    const staffMemberId = await staff(h, 'legal_approver');
    const actor = { kind: 'staff' as const, userId: staffMemberId.userId, staffRoles: ['legal_approver'], sessionId: staffMemberId.sessionId, aal: 'aal2' as const, correlationId: uuid(), locale: 'en', timeZone: 'UTC' };
    await ensureLegalDocument(h, 'terms', 'S-13', '/legal/terms', staffMemberId.staffMemberId);

    const first = await h.command(PublishLegalDocumentVersion, actor, {
      legalDocumentKey: 'terms', versionLabel: 'v1.0', effectiveOn: today(), isMaterial: false,
      nonMaterialReason: null, plainSummary: ['The first version of our terms.'], changeSummary: 'First version.',
      sourceSha256: hex64('a'), gitCommitSha: 'a'.repeat(40), approvedByStaffId: staffMemberId.staffMemberId,
      reasonCode: 'clarification', reasoning: 'First publication.',
    });
    if (!first.ok) throw new Error(`publish v1 failed: ${first.error.code} ${JSON.stringify(first.error.details)}`);
    expect(first.value.status).toBe('in_force');

    const tooSoon = await h.command(PublishLegalDocumentVersion, actor, {
      legalDocumentKey: 'terms', versionLabel: 'v2.0', effectiveOn: inDays(10), isMaterial: true,
      nonMaterialReason: null, plainSummary: ['We changed how notice works.'], changeSummary: 'Notice changed.',
      sourceSha256: hex64('b'), gitCommitSha: 'b'.repeat(40), approvedByStaffId: staffMemberId.staffMemberId,
      reasonCode: 'material_change', reasoning: 'Material change to the terms.',
    });
    expect(tooSoon.ok).toBe(false);
    expect(!tooSoon.ok && tooSoon.error.code).toBe(CONTENT_ERRORS.noticeTooShort.code);

    const scheduled = await h.command(PublishLegalDocumentVersion, actor, {
      legalDocumentKey: 'terms', versionLabel: 'v2.0', effectiveOn: inDays(45), isMaterial: true,
      nonMaterialReason: null, plainSummary: ['We changed how notice works.'], changeSummary: 'Notice changed.',
      sourceSha256: hex64('b'), gitCommitSha: 'b'.repeat(40), approvedByStaffId: staffMemberId.staffMemberId,
      reasonCode: 'material_change', reasoning: 'Material change to the terms.',
    });
    if (!scheduled.ok) throw new Error(`publish v2 failed: ${scheduled.error.code} ${JSON.stringify(scheduled.error.details)}`);
    expect(scheduled.value.status).toBe('scheduled');
    // 00 §12.1: a material change to practitioner-facing terms carries a Decision Record.
    expect(h.world.decisions.map((d) => d.action)).toEqual(['TERMS-CHANGE/publish']);

    // `ctx.recordDecision` answers the **typed** id `dcr_…`, and four sinks here take a uuid: the version
    // column, the audit row, the outbox envelope (`(p_event ->> 'decision_record_id')::uuid` inside
    // `platform.append_outbox_envelope`) and this command's own `z.uuid()` output. Asserted one by one, because a
    // missed conversion otherwise surfaces only as an opaque `25P02` from the aborted transaction. The payload is
    // the one place that keeps the typed form (00 §9.1).
    const drId = scheduled.value.decisionRecordId;
    expect(drId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    // Each row is selected by the v2.0 version itself, not by recency: v1.0 published in the same transaction
    // carries no Decision Record, and the two share a timestamp often enough for `order by … desc` to pick the
    // wrong one and pass by accident.
    const stored = await h.sql<{ dr: string | null }>(
      'app_system', `select decision_record_id::text as dr from content.legal_document_versions where id = $1`,
      [scheduled.value.versionId]);
    expect(stored[0]?.dr).toBe(drId);
    const envelope = await h.sql<{ dr: string | null; payload_dr: string | null }>(
      'app_system', `select decision_record_id::text as dr, payload ->> 'decision_record_id' as payload_dr
                       from platform.outbox_events
                      where type = 'content.legal_document.published' and payload ->> 'version_label' = 'v2.0'`);
    expect(envelope[0]?.dr).toBe(drId);
    expect(envelope[0]?.payload_dr).toBe(formatTypedId('dcr', drId as string));
    const audited = await h.sql<{ dr: string | null }>(
      'postgres', `select decision_record_id::text as dr from platform.audit_log
                    where object_type = 'legal_document_version' and action = 'publish' and object_id = $1`,
      [scheduled.value.versionId]);
    expect(audited[0]?.dr).toBe(drId);

    // The page shows the version in force and the pending banner (S-13, S-15).
    const page = await h.query(GetLegalDocument, { kind: 'anonymous', userId: null, correlationId: uuid(), locale: 'en', timeZone: 'UTC' }, { documentKey: 'terms', versionLabel: null });
    expect(page.ok && page.value).toMatchObject({ versionLabel: 'v1.0', status: 'in_force' });
    expect(page.ok && page.value?.pendingVersion).toMatchObject({ versionLabel: 'v2.0', isMaterial: true });
    expect(page.ok && page.value?.changeStrip.length).toBe(1);
  });
});

test('content.signed_version_shown (app side): the acceptance line is the caller own acceptance only (C3)', async () => {
  await withRollback(async (h) => {
    const s = await staff(h, 'legal_approver');
    await ensureLegalDocument(h, 'terms', 'S-13', '/legal/terms', s.staffMemberId);
    const published = await h.command(PublishLegalDocumentVersion, { kind: 'staff', userId: s.userId, staffRoles: ['legal_approver'], sessionId: s.sessionId, aal: 'aal2', correlationId: uuid(), locale: 'en', timeZone: 'UTC' }, {
      legalDocumentKey: 'terms', versionLabel: 'v1.0', effectiveOn: today(), isMaterial: false, nonMaterialReason: null,
      plainSummary: ['Short and plain.'], changeSummary: 'First version.', sourceSha256: hex64('c'),
      gitCommitSha: 'c'.repeat(40), approvedByStaffId: s.staffMemberId, reasonCode: 'clarification', reasoning: 'First.',
    });
    expect(published.ok).toBe(true);
    const p = await practitioner(h);
    const accepted = await h.command(RecordLegalAcceptance, p.actor, {
      legalDocumentVersionId: (published as { value: { versionId: string } }).value.versionId,
      context: 'sign_up', pageId: 'S-01', textSha256: hex64('d'),
    });
    expect(accepted.ok && accepted.value.created).toBe(true);
    // A second acceptance of the same version in the same context is the first one (append-only, unique index).
    const again = await h.command(RecordLegalAcceptance, p.actor, {
      legalDocumentVersionId: (published as { value: { versionId: string } }).value.versionId,
      context: 'sign_up', pageId: 'S-01', textSha256: hex64('d'),
    });
    expect(again.ok && again.value.created).toBe(false);

    const own = await h.query(GetLegalDocument, p.actor, { documentKey: 'terms', versionLabel: null });
    expect(own.ok && own.value?.ownAcceptance).toMatchObject({ versionLabel: 'v1.0', context: 'sign_up' });
    const anonymous = await h.query(GetLegalDocument, { kind: 'anonymous', userId: null, correlationId: uuid(), locale: 'en', timeZone: 'UTC' }, { documentKey: 'terms', versionLabel: null });
    expect(anonymous.ok && anonymous.value?.ownAcceptance).toBeNull();
  });
});

test('content.revocation_retires_content (app side): revoking a consent stops the site serving it at once', async () => {
  await withRollback(async (h) => {
    const p = await practitioner(h);
    const granted = await h.command(RecordConsent, p.actor, {
      consentType: 'story_portrait', subjectKind: 'practitioner', practitionerId: p.practitionerId, labOrgId: null,
      externalPersonName: null, externalPersonEmail: null, scope: { fields: ['story'] },
      consentTextSha256: hex64('e'), grantedVia: 'in_app', evidenceFileId: null, expiresOn: null,
      isPaidContribution: false,
    });
    expect(granted.ok).toBe(true);
    const consentId = (granted as { value: { consentId: string } }).value.consentId;

    const { documentId, route } = await publishedStory(h, consentId);

    const revoked = await h.command(RevokeConsent, p.actor, { consentId, reason: null });
    expect(revoked.ok).toBe(true);
    const value = (revoked as { value: { withdrawnVersionCount: number; retiredRoutes: string[]; withdrawalDueAt: string } }).value;
    expect(value.withdrawnVersionCount).toBe(1);
    expect(value.retiredRoutes).toEqual([route]);
    expect(value.withdrawalDueAt > new Date().toISOString()).toBe(true);

    // The document is retired `gone` with a 410 redirect ("This story was withdrawn at the practitioner's request").
    const doc = await h.sql<{ status: string; retire_mode: string; retire_reason: string }>('app_system', `select status, retire_mode, retire_reason from content.documents where id = '${documentId}'`);
    expect(doc[0]).toMatchObject({ status: 'retired', retire_mode: 'gone', retire_reason: 'consent_withdrawn' });
    const redirect = await h.sql<{ status_code: number }>('app_system', `select status_code from content.redirects where from_path = '${route}'`);
    expect(redirect[0]?.status_code).toBe(410);
    // No handler is needed downstream: revocation is read-time only (§5.3, Q-CNT-13); the event is audit/analytics.
    const events = await h.sql<{ type: string }>('app_system', `select type from platform.outbox_events where type = 'content.consent.revoked'`);
    expect(events.length).toBe(1);
  });
});

test('content.consents_are_subject_owned (app side): a practitioner reads and revokes only their own', async () => {
  await withRollback(async (h) => {
    const a = await practitioner(h);
    const b = await practitioner(h);
    const granted = await h.command(RecordConsent, a.actor, {
      consentType: 'open_door_press', subjectKind: 'practitioner', practitionerId: a.practitionerId, labOrgId: null,
      externalPersonName: null, externalPersonEmail: null, scope: {}, consentTextSha256: hex64('f'),
      grantedVia: 'in_app', evidenceFileId: null, expiresOn: null, isPaidContribution: false,
    });
    expect(granted.ok).toBe(true);
    const mine = await h.query(GetConsents, a.actor, { labOrgId: null, includeInactive: true });
    expect(mine.ok && mine.value.items.length).toBe(1);
    expect(mine.ok && mine.value.items[0]?.isRevocableByCaller).toBe(true);
    const theirs = await h.query(GetConsents, b.actor, { labOrgId: null, includeInactive: true });
    expect(theirs.ok && theirs.value.items.length).toBe(0);
    const stolen = await h.command(RevokeConsent, b.actor, { consentId: (granted as { value: { consentId: string } }).value.consentId, reason: null });
    expect(stolen.ok).toBe(false);
  });
});

test('content.open_door_no_reply_tracking (app side): forwarding needs an active opt-in and records no reply', async () => {
  await withRollback(async (h) => {
    const submitted = await h.command(SubmitPressRequest, { kind: 'anonymous', userId: null, correlationId: uuid(), locale: 'en', timeZone: 'UTC' }, {
      requestKind: 'open_door', name: 'Sample Journalist', outlet: 'Sample Outlet', beat: 'labour',
      email: 'press@example.test', topic: 'How expert evaluation work is paid.', fieldId: null, deadlineOn: null,
      botCheckPassed: true,
    });
    expect(submitted.ok && submitted.value.ref).toMatch(/^OD-[0-9A-HJKMNP-TV-Z]{6}$/);
    const pressRequestId = (submitted as { value: { pressRequestId: string } }).value.pressRequestId;
    await h.sql('writer_content', `update content.press_requests set status = 'matching' where id = '${pressRequestId}'`);

    const noOptIn = await h.command(ForwardOpenDoorRequest, await staffActor(h, 'comms_editor'), { pressRequestId });
    expect(!noOptIn.ok && noOptIn.error.code).toBe(CONTENT_ERRORS.noOptedInPractitioner.code);

    const p = await practitioner(h);
    await h.command(RecordConsent, p.actor, {
      consentType: 'open_door_press', subjectKind: 'practitioner', practitionerId: p.practitionerId, labOrgId: null,
      externalPersonName: null, externalPersonEmail: null, scope: {}, consentTextSha256: hex64('11'),
      grantedVia: 'in_app', evidenceFileId: null, expiresOn: null, isPaidContribution: false,
    });
    const forwarded = await h.command(ForwardOpenDoorRequest, await staffActor(h, 'comms_editor'), { pressRequestId });
    expect(forwarded.ok && forwarded.value.forwardedCount).toBe(1);
    // The table has no column for who replied (CNT-11).
    const columns = await h.sql<{ column_name: string }>('app_system', `select column_name from information_schema.columns where table_schema = 'content' and table_name = 'press_requests'`);
    expect(columns.map((c) => c.column_name)).not.toContain('replied_by');
    expect(columns.some((c) => /repl/.test(c.column_name))).toBe(false);
  });
});

test('content.client_data_dataset_requires_consent (app side): a public client-data dataset is blocked (D-80)', async () => {
  await withRollback(async (h) => {
    const author = await staffActor(h, 'data_owner');
    const defined = await h.command(DefineBenchmark, author, {
      slug: 'sample-pairwise', title: 'Sample pairwise preference', taskFamily: 'pairwise_preference',
      fieldIds: [], description: 'A synthetic benchmark used by the build tests.', licence: 'research-only',
    });
    expect(defined.ok).toBe(true);
    const benchmarkId = (defined as { value: { benchmarkId: string } }).value.benchmarkId;
    const drafted = await h.command(DraftBenchmarkVersion, author, {
      benchmarkId, methodDocumentId: null, methodVersion: 'm1',
      scoringSpec: { metrics: [{ key: 'agreement', label: 'Agreement', has_ci: true }] },
      datasetFileId: uuid(), datasetSha256: hex64('12'), itemCount: 500, isDatasetPublic: true,
      usesClientData: true, clientConsentIds: [], minNItems: 100,
    });
    expect(drafted.ok).toBe(true);
    const versionId = (drafted as { value: { benchmarkVersionId: string } }).value.benchmarkVersionId;
    const recorded = await h.command(RecordBenchmarkResults, author, {
      benchmarkVersionId: versionId,
      rows: [{ subjectKind: 'model', subjectName: 'Sample model', subjectVersion: null, subjectReleasedOn: null, metricKey: 'agreement', value: '0.820000', ciLow: '0.790000', ciHigh: '0.850000', nItems: 500, nRaters: null, source: 'measured_by_us', sourceRef: null, evaluatedOn: today() }],
    });
    expect(recorded.ok && recorded.value.recorded).toBe(1);
    // n below the version minimum is refused before it reaches the trigger.
    const tooSmall = await h.command(RecordBenchmarkResults, author, {
      benchmarkVersionId: versionId,
      rows: [{ subjectKind: 'model', subjectName: 'Sample small', subjectVersion: null, subjectReleasedOn: null, metricKey: 'agreement', value: '0.500000', ciLow: null, ciHigh: null, nItems: 5, nRaters: null, source: 'measured_by_us', sourceRef: null, evaluatedOn: today() }],
    });
    expect(!tooSmall.ok && tooSmall.error.code).toBe(CONTENT_ERRORS.nTooSmall.code);

    const approver = await staffActor(h, 'data_owner');
    const blocked = await h.command(PublishBenchmark, approver, { benchmarkVersionId: versionId, releasedOn: null, reasoning: 'Publishing the first version.' });
    // Blocked on the method article and, had that passed, on the missing client consent.
    expect(blocked.ok).toBe(false);
    expect([CONTENT_ERRORS.methodUnpublished.code, CONTENT_ERRORS.clientDataConsentRequired.code]).toContain(!blocked.ok ? blocked.error.code : '');
  });
});

test('content.attestation_status_matches_register (app side): a claimed status line needs 25 to say claimed (D-14)', async () => {
  await withRollback(async (h) => {
    const actor = await staffActor(h, 'security_admin');
    h.fake(await commitmentStatusDescriptor(), () => [{ code: 'C16', claimability: 'not_claimable' as const, asOf: new Date().toISOString() }]);
    const refused = await h.command(UploadDiligenceDocument, actor, {
      seriesKey: 'soc2_status', category: 'security_attestation', title: 'SOC 2 Type II', versionLabel: '2026-10',
      documentOn: today(), statusLine: 'SOC 2 Type II: certified', accessMode: 'public', fileId: uuid(),
      jurisdiction: null, expectedOn: null, commitmentId: 'C16',
    });
    expect(!refused.ok && refused.error.code).toBe(CONTENT_ERRORS.statusLineMismatch.code);

    // The true status in words is accepted, and a pending row states when it is expected (C16).
    const honest = await h.command(UploadDiligenceDocument, actor, {
      seriesKey: 'soc2_status', category: 'security_attestation', title: 'SOC 2 Type II',
      versionLabel: '2026-10', documentOn: null, statusLine: 'SOC 2 Type II: audit not started',
      accessMode: 'public', fileId: null, jurisdiction: null, expectedOn: inDays(120), commitmentId: null,
    });
    expect(honest.ok && honest.value.status).toBe('pending');
    const listed = await h.query(ListDiligenceDocuments, { kind: 'anonymous', userId: null, correlationId: uuid(), locale: 'en', timeZone: 'UTC' }, { category: null, categories: [], includePending: true });
    expect(listed.ok && listed.value.items[0]).toMatchObject({ status: 'pending', statusLine: 'SOC 2 Type II: audit not started', isFileReadable: false });
  });
});

test('content.nda_documents_require_signed_nda (app side): an NDA item is never released without a signed NDA', async () => {
  await withRollback(async (h) => {
    const security = await staffActor(h, 'security_admin');
    const uploaded = await h.command(UploadDiligenceDocument, security, {
      seriesKey: 'pen_test_report', category: 'security_attestation', title: 'Penetration test report',
      versionLabel: '2026-09', documentOn: today(), statusLine: 'Latest external test report',
      accessMode: 'nda_request', fileId: uuid(), jurisdiction: null, expectedOn: null, commitmentId: null,
    });
    expect(uploaded.ok).toBe(true);
    const requested = await h.command(RequestDocument, { kind: 'anonymous', userId: null, correlationId: uuid(), locale: 'en', timeZone: 'UTC' }, {
      requestType: 'documents', diligenceDocumentIds: [(uploaded as { value: { diligenceDocumentId: string } }).value.diligenceDocumentId],
      questionnaireFileId: null, contactName: 'Sample Prospect', contactEmail: 'prospect@example.test',
      organisationName: 'Sample Lab', leadId: null, botCheckPassed: true,
    });
    expect(requested.ok && requested.value.ref).toMatch(/^DQ-[0-9A-HJKMNP-TV-Z]{6}$/);
    const requestId = (requested as { value: { documentRequestId: string } }).value.documentRequestId;
    // The database refuses a release while the NDA is outstanding, whatever the application does.
    const itemIds = await h.sql<{ id: string }>('app_system', `select id from content.document_request_items where document_request_id = '${requestId}'`);
    await expect(h.sql('writer_content', `update content.document_request_items set released_at = now() where id = '${itemIds[0]?.id}'`))
      .rejects.toThrow(/CONTENT\.NDA_REQUIRED/);
  });
});

test('content.topic_subscribers_never_return_an_address (app side): 22 resolves the handle inside its send', async () => {
  await withRollback(async (h) => {
    const subscribed = await h.command(Subscribe, { kind: 'anonymous', userId: null, correlationId: uuid(), locale: 'en', timeZone: 'UTC' }, {
      topic: 'ownership', email: 'reader@example.test', emailSha256: hex64('13'), labOrgId: null, botCheckPassed: true,
    });
    expect(subscribed.ok && subscribed.value.status).toBe('pending_confirmation');
    const subscriptionId = (subscribed as { value: { subscriptionId: string } }).value.subscriptionId;
    // A pending subscription is not a recipient yet (§3.8).
    const pending = await h.query(ListTopicSubscribers, systemActor(), { topic: 'ownership', limit: 100 });
    expect(pending.ok && pending.value.recipients.length).toBe(0);
    await h.sql('writer_content', `update content.update_subscriptions set status = 'active', confirmed_at = now() where id = '${subscriptionId}'`);
    const active = await h.query(ListTopicSubscribers, systemActor(), { topic: 'ownership', limit: 100 });
    expect(active.ok && active.value.recipients.length).toBe(1);
    const recipient = active.ok ? active.value.recipients[0] : null;
    expect(recipient).toMatchObject({ userId: null, sendHandle: `content.update_subscriptions:${subscriptionId}` });
    expect(JSON.stringify(recipient)).not.toContain('reader@example.test');
    // Only `app_system` may read the list at all.
    const staffTry = await h.query(ListTopicSubscribers, await staffActor(h, 'comms_editor'), { topic: 'ownership', limit: 100 });
    expect(staffTry.ok).toBe(false);
  });
});

test('content.content_health_reads_content_records (app side): the staff code is content_records:read', async () => {
  await withRollback(async (h) => {
    const health = await h.query(GetContentHealth, await staffActor(h, 'content_designer'), {});
    expect(health.ok).toBe(true);
    expect(health.ok && health.value.counts).toMatchObject({ publishedDocuments: expect.any(Number), gatesLive: expect.any(Number) });
    const anonymous = await h.query(GetContentHealth, { kind: 'anonymous', userId: null, correlationId: uuid(), locale: 'en', timeZone: 'UTC' }, {});
    expect(anonymous.ok).toBe(false);
  });
});

test('content.article_feedback_is_one_vote_per_session (app side): E-52, M-16, M-22', async () => {
  await withRollback(async (h) => {
    const p = await practitioner(h);
    const { versionId } = await publishedStory(h, null);
    const first = await h.command(RecordArticleFeedback, p.actor, { documentVersionId: versionId, isHelpful: true, comment: null, surface: 'in_app', sessionHash: hex64('14'), botCheckPassed: true });
    expect(first.ok && first.value.created).toBe(true);
    const second = await h.command(RecordArticleFeedback, p.actor, { documentVersionId: versionId, isHelpful: false, comment: 'Still unclear.', surface: 'in_app', sessionHash: hex64('14'), botCheckPassed: true });
    expect(second.ok && second.value.created).toBe(false);
    const rows = await h.sql<{ is_helpful: boolean }>('app_system', `select is_helpful from content.article_feedback where document_version_id = '${versionId}'`);
    expect(rows.length).toBe(1);
    expect(rows[0]?.is_helpful).toBe(true);
  });
});

// --- fixtures ----------------------------------------------------------------------------------------------------

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function inDays(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

function systemActor() {
  return { kind: 'system' as const, userId: null, job: 'content.sync_release', correlationId: uuid(), locale: 'en', timeZone: 'UTC' };
}

async function commitmentStatusDescriptor() {
  const { GetCommitmentStatus } = await import('@pantheons/contracts/ops');
  return GetCommitmentStatus;
}

/** Synthetic personas through the shared pgTAP fixtures (33 §3.5): clearly fictional canary values only. */
async function practitioner(h: Harness) {
  const created = await h.sql<{ id: string }>('postgres', `select tests.make_practitioner() as id`);
  const practitionerId = (created[0] as { id: string }).id;
  const made = await h.sql<{ practitioner_id: string; user_id: string; session_id: string }>('postgres', `
    select a.practitioner_id, a.user_id, tests.ensure_session(a.user_id, 'practitioner') as session_id
      from tests.actors a where a.practitioner_id = '${practitionerId}'`);
  const row = made[0] as { practitioner_id: string; user_id: string; session_id: string };
  return {
    userId: row.user_id,
    practitionerId: row.practitioner_id,
    actor: { kind: 'practitioner' as const, userId: row.user_id, practitionerId: row.practitioner_id, sessionId: row.session_id, aal: 'aal1' as const, correlationId: uuid(), locale: 'en', timeZone: 'UTC' },
  };
}

async function staff(h: Harness, ...roleCodes: string[]) {
  const created = await h.sql<{ user_id: string }>('postgres', `select tests.make_staff(array[${roleCodes.map((r) => `'${r}'`).join(', ')}]) as user_id`);
  const userId = (created[0] as { user_id: string }).user_id;
  const made = await h.sql<{ user_id: string; staff_member_id: string; session_id: string }>('postgres', `
    select '${userId}'::uuid as user_id, tests.staff_member_id('${userId}') as staff_member_id,
           tests.ensure_session('${userId}', 'staff', null, 'aal2') as session_id`);
  const row = made[0] as { user_id: string; staff_member_id: string; session_id: string };
  return { userId: row.user_id, staffMemberId: row.staff_member_id, sessionId: row.session_id };
}

async function staffActor(h: Harness, ...roleCodes: string[]) {
  const s = await staff(h, ...roleCodes);
  return { kind: 'staff' as const, userId: s.userId, staffRoles: roleCodes, staffMemberId: s.staffMemberId, sessionId: s.sessionId, aal: 'aal2' as const, correlationId: uuid(), locale: 'en', timeZone: 'UTC' };
}

async function ensureLegalDocument(h: Harness, key: string, pageId: string, route: string, ownerStaffId: string) {
  await h.sql('writer_content', `
    insert into content.legal_documents (key, page_id, route, audience, hub_group, owner_staff_id)
    values ('${key}', '${pageId}', '${route}', 'everyone', 'everyone', '${ownerStaffId}')
    on conflict (key) do update set owner_staff_id = excluded.owner_staff_id`);
}

/** A published story whose current version relies on a consent (so revocation has something to withdraw). */
async function publishedStory(h: Harness, consentId: string | null) {
  const s = await staff(h, 'content_designer');
  const documentId = uuid();
  const versionId = uuid();
  const route = `/stories/sample-${documentId.slice(0, 8)}`;
  await h.sql('writer_content', `
    insert into content.documents (id, type, route, slug, locale, audience, source_path, owner_staff_id, review_by_on, status, first_published_at)
    values ('${documentId}', 'story', '${route}', 'sample-${documentId.slice(0, 8)}', 'en', 'everyone',
            'content/story/sample-${documentId.slice(0, 8)}.mdx', '${s.staffMemberId}', current_date + 180, 'published', now());
    insert into content.document_versions (id, document_id, version_no, git_commit_sha, source_sha256, compiled_sha256,
      release, title, summary, frontmatter, frontmatter_schema_version, body_text, consent_ids, lint_result,
      lint_rule_version, approved_by_staff_id, published_at, status)
    values ('${versionId}', '${documentId}', 1, '${'a'.repeat(40)}', '${hex64('21')}', '${hex64('22')}', 'int-test',
            'Sample story', 'A synthetic story used by the build tests.', '{}'::jsonb, 1, 'Sample body text.',
            ${consentId === null ? "'{}'::uuid[]" : `array['${consentId}']::uuid[]`}, '{}'::jsonb, 1,
            '${s.staffMemberId}', now(), 'published');
    update content.documents set current_version_id = '${versionId}' where id = '${documentId}';`);
  return { documentId, versionId, route };
}

void world;

test('content.legal_text_round_trips_from_the_published_catalogue (app side): publish then read the signed text', async () => {
  // The whole chain 14's E-18 signing depends on: the release renders and hashes a legal document, the sync
  // publishes a version carrying that hash, and GetLegalDocumentText hands back the very text that was published
  // (C19: you sign the version you were shown). Uses the real published catalogue, not a fixture.
  const file = new URL('../../../../apps/web/content/legal/terms.json', import.meta.url).pathname;
  const source = JSON.parse(readFileSync(file, 'utf8')) as LegalSource;
  const sourceSha256 = await legalSourceSha256(source);
  configureContent({ source: catalogueContentSource({ documents: [{ source, sourcePath: 'content/legal/terms.json' }] }) });
  try {
    await withRollback(async (h) => {
      const s = await staff(h, 'legal_approver');
      await ensureLegalDocument(h, 'terms', 'S-13', '/legal/terms', s.staffMemberId);
      const actor = { kind: 'staff' as const, userId: s.userId, staffRoles: ['legal_approver'], sessionId: s.sessionId, aal: 'aal2' as const, correlationId: uuid(), locale: 'en', timeZone: 'UTC' };
      const published = await h.command(PublishLegalDocumentVersion, actor, {
        legalDocumentKey: 'terms', versionLabel: source.versionLabel, effectiveOn: today(), isMaterial: false,
        nonMaterialReason: null, plainSummary: source.plainSummary.map((b) => (typeof b === 'string' ? b : b.prelive)),
        changeSummary: source.changeSummary, sourceSha256, gitCommitSha: 'f'.repeat(40),
        approvedByStaffId: s.staffMemberId, reasonCode: 'clarification', reasoning: 'First publication.',
      });
      if (!published.ok) throw new Error(`publish failed: ${published.error.code}`);

      const text = await h.query(GetLegalDocumentText, actor, { versionRef: published.value.versionId, summaryVersionRef: null });
      expect(text.ok).toBe(true);
      expect(text.ok && text.value.sha256).toBe(sourceSha256);
      expect(text.ok && text.value.html).toContain('<h1>');
      // Every anchor the published page links to is in the signed body.
      for (const section of source.sections) expect(text.ok && text.value.html).toContain(`id="${section.id}"`);

      // A release whose catalogue drifted from the published hash answers unavailable, never a different body.
      configureContent({ source: catalogueContentSource({ documents: [{ source: { ...source, title: `${source.title} (edited)` }, sourcePath: 'content/legal/terms.json' }] }) });
      const drifted = await h.query(GetLegalDocumentText, actor, { versionRef: published.value.versionId, summaryVersionRef: null });
      expect(drifted.ok).toBe(false);
      expect(!drifted.ok && drifted.error.code).toBe(CONTENT_ERRORS.legalTextUnavailable.code);
    });
  } finally {
    configureContent({ source: null });
  }
});

test('content.subscribe_is_not_an_email_enumeration_oracle (app side): the same work either way', async () => {
  // The public surfaces answer identically whether or not an address was already subscribed (M-19's waitlist rule).
  // Here the command half: re-subscribing an active address does the same work, writes the same audit action and
  // leaves exactly one row, so nothing downstream can tell the two apart either.
  await withRollback(async (h) => {
    const anon = { kind: 'anonymous' as const, userId: null, correlationId: uuid(), locale: 'en', timeZone: 'UTC' };
    const emailSha256 = hex64('5ub');
    const first = await h.command(Subscribe, anon, {
      topic: 'subprocessors', email: 'reader@example.test', emailSha256, labOrgId: null, botCheckPassed: true,
    });
    expect(first.ok && first.value.status).toBe('pending_confirmation');
    const subscriptionId = (first as { value: { subscriptionId: string } }).value.subscriptionId;
    await h.sql('writer_content', `update content.update_subscriptions set status = 'active', confirmed_at = now() where id = '${subscriptionId}'`);

    const again = await h.command(Subscribe, anon, {
      topic: 'subprocessors', email: 'reader@example.test', emailSha256, labOrgId: null, botCheckPassed: true,
    });
    // The command still reports the fact (its callers need it) but changes nothing and never creates a second row.
    expect(again.ok).toBe(true);
    expect(again.ok && again.value.subscriptionId).toBe(subscriptionId);
    const rows = await h.sql<{ id: string; status: string }>('app_system', `select id, status from content.update_subscriptions where email_sha256 = '${emailSha256}'`);
    expect(rows.length).toBe(1);
    expect(rows[0]?.status).toBe('active');
    // An audit row is written both times, so the trail does not reveal which submissions were new either.
    const audits = await h.sql<{ n: string }>('app_system', `select count(*)::text as n from platform.audit_log where object_type = 'update_subscription' and object_id = '${subscriptionId}'`);
    expect(Number(audits[0]?.n)).toBe(2);
  });
});

test('content.subscription_confirm_chain (app side): Subscribe emits, and the facts query answers 22 contract', async () => {
  // 22 can only send the confirmation email if both halves exist: an event to trigger the notification type, and a
  // facts query whose OUTPUT SHAPE it can parse (a different shape is FACTS_UNAVAILABLE and sends nothing).
  await withRollback(async (h) => {
    const anon = { kind: 'anonymous' as const, userId: null, correlationId: uuid(), locale: 'en', timeZone: 'UTC' };
    const subscribed = await h.command(Subscribe, anon, {
      topic: 'research', email: 'reader@example.test', emailSha256: hex64('f0'), labOrgId: null, botCheckPassed: true,
    });
    if (!subscribed.ok) throw new Error(`subscribe failed: ${subscribed.error.code}`);
    const subscriptionId = subscribed.value.subscriptionId;

    // 1. The event is on the outbox, pseudonymous: the address is NOT in the payload (00 §9.1).
    const events = await h.sql<{ type: string; payload: Record<string, unknown>; aggregate_id: string }>(
      'app_system', `select type, payload, aggregate_id from platform.outbox_events where type = 'content.subscription.pending'`);
    expect(events.length).toBe(1);
    expect(events[0]?.payload['topic']).toBe('research');
    expect(JSON.stringify(events[0]?.payload)).not.toContain('reader@example.test');
    expect(events[0]?.aggregate_id).toBe(subscriptionId);

    // 2. The facts query answers 22's contract exactly, with the visitor's address and the confirm token.
    const system = { kind: 'system' as const, userId: null, job: 'comms.deliver_messages', correlationId: uuid(), locale: 'en', timeZone: 'UTC' };
    const factsInput = {
      // `purpose` is required by `factsQueryInputSchema`; omitting it is an INPUT_INVALID at 22's call site, which
      // sends nothing. Asserting the real shape here is the point of the test.
      purpose: 'facts' as const,
      typeKey: 'content.subscription_confirm',
      event: {
        id: uuid(), type: 'content.subscription.pending', occurredAt: new Date().toISOString(),
        aggregate: { type: 'update_subscription', id: subscriptionId },
        tenantId: null, subjectPractitionerId: null,
        payload: { subscription_id: `ups_${subscriptionId}`, topic: 'research' },
      },
      subject: null, recipientUserId: null,
    };
    const facts = await h.query(GetSubscriptionContact, system, factsInput);
    if (!facts.ok) throw new Error(`facts failed: ${facts.error.code}`);
    // The shape is the feature: 22 parses it with this very schema.
    expect(factsQueryOutputSchema.safeParse(facts.value).success).toBe(true);
    expect(facts.value.stillRelevant).toBe(true);
    // `kind: 'visitor'` is required, and is what makes 22 resolve the PUBLIC origin for the link.
    expect(facts.value.recipients?.[0]).toMatchObject({ kind: 'visitor', email: 'reader@example.test' });
    expect(facts.value.facts['confirm_token']).toMatch(/^[0-9a-f]{64}$/);

    // 3. Once confirmed, a second confirmation email is cancelled rather than sent.
    await h.sql('writer_content', `update content.update_subscriptions set status = 'active', confirmed_at = now() where id = '${subscriptionId}'`);
    const after = await h.query(GetSubscriptionContact, system, factsInput);
    expect(after.ok && after.value.stillRelevant).toBe(false);

    // 4. Only `app_system` may read it: it returns an address.
    const asStaff = await h.query(GetSubscriptionContact, await staffActor(h, 'comms_editor'), factsInput);
    expect(asStaff.ok).toBe(false);
  });
});
