/**
 * The Standing kernel commands wired as the CommandEnvironment ports (18 §4.1, §5.1; 37 §5) against the real
 * local database, in rolled-back transactions. Reason-code version 1 ships as a draft (no DR can be recorded in
 * production until ts_lead and legal_approver publish it, 18 §3.7); each test publishes it inside its own
 * rolled-back transaction.
 */
import { defineCommand, systemActor, toUuid, type ActorContext } from '@pantheons/kernel';
import { afterAll, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createEvidenceAttacher } from '../../src/registry';
import { closeDb, hex64, withRollback, type Harness } from './harness';

afterAll(async () => closeDb());

const REASONING = 'The original team withdrew the review because the account owner was verified again.';

const RecordWithdraw = defineCommand({
  name: 'standing.TestRecordWithdraw',
  consequential: true,
  reasonFamily: 'REVIEW',
  input: z.object({ subjectId: z.uuid(), reasoning: z.string(), inWriter: z.boolean(), commandExecutionId: z.uuid().optional() }),
  authorize: () => true,
  handler: async (ctx, input) => {
    const record = () =>
      ctx.recordDecision({
        action: 'REVIEW/withdraw',
        reasonCode: 'REVIEW/overturned',
        reasoning: input.reasoning,
        subject: { type: 'account_review', id: input.subjectId },
        commitments: ['C4'],
        ...(input.commandExecutionId ? { commandExecutionId: input.commandExecutionId } : {}),
      });
    return input.inWriter ? ctx.asWriter('standing', () => record()) : record();
  },
});

/**
 * Same DR, but with a reason code no taxonomy version holds. `record_decision` joins only the **published**
 * version, so an unknown code and a code that exists only in a draft fail identically
 * (`STANDING.REASON_CODE_NOT_CURRENT`). The control is stated this way because whether a taxonomy is published is
 * ambient state of the shared database — migration 20261010590000 publishes version 1 on every fresh reset, and a
 * seeded world publishes one too — so asserting "the taxonomy is a draft" was a test that passed or failed
 * depending on what else had run.
 */
const RecordUnknownReason = defineCommand({
  name: 'standing.TestRecordUnknownReason',
  consequential: true,
  reasonFamily: 'REVIEW',
  input: z.object({ subjectId: z.uuid(), reasoning: z.string() }),
  authorize: () => true,
  handler: async (ctx, input) =>
    ctx.recordDecision({
      action: 'REVIEW/withdraw',
      reasonCode: 'REVIEW/not_in_any_published_version',
      reasoning: input.reasoning,
      subject: { type: 'account_review', id: input.subjectId },
      commitments: ['C4'],
    }),
});

const OpsRecordsStandingAction = defineCommand({
  name: 'ops.TestRecordStandingAction',
  consequential: true,
  reasonFamily: 'REVIEW',
  input: z.object({ subjectId: z.uuid() }),
  authorize: () => true,
  handler: async (ctx, input) =>
    ctx.recordDecision({ action: 'REVIEW/withdraw', reasonCode: 'REVIEW/overturned', reasoning: REASONING, subject: { type: 'account_review', id: input.subjectId }, commitments: ['C4'] }),
});

const OpenWithoutRoute = defineCommand({
  name: 'standing.TestOpenWithoutRoute',
  consequential: true,
  reasonFamily: 'RESTRICT',
  input: z.object({ subjectId: z.uuid(), evidenceItemId: z.string() }),
  authorize: () => true,
  handler: async (ctx, input) =>
    ctx.recordDecision({
      action: 'REVIEW/open',
      reasonCode: 'RESTRICT/identity_mismatch',
      reasoning: 'Identity on the account does not match the verified identity document on file.',
      evidence: [{ evidenceItemId: input.evidenceItemId, visible: true }],
      subject: { type: 'account_review', id: input.subjectId },
      commitments: ['C4', 'C5'],
    }),
});

const Attach = defineCommand({
  name: 'standing.TestAttachEvidence',
  consequential: false,
  input: z.object({ fileId: z.uuid(), mediaKind: z.enum(['document', 'image']), description: z.string().optional() }),
  authorize: () => true,
  handler: async (ctx, input) =>
    createEvidenceAttacher({ tx: ctx.tx, actor: ctx.actor, module: 'standing' }).attachEvidence({
      fileId: input.fileId,
      source: 'ts_case',
      mediaKind: input.mediaKind,
      ...(input.description ? { description: input.description } : {}),
    }),
});

const job = (): ActorContext => systemActor('standing.test_kernel', crypto.randomUUID());

async function publishTaxonomy(h: Harness): Promise<void> {
  await h.admin("update standing.reason_code_versions set status = 'published', effective_from = now() - interval '1 minute' where version_no = 1 and status = 'draft'");
}

async function evidenceFile(h: Harness): Promise<string> {
  const fileId = crypto.randomUUID();
  await h.admin(
    `insert into platform.files (id, bucket, object_path, path_scope, owner_module, owner_type, owner_id, classification, access_permission,
       declared_mime_type, size_bytes, max_size_bytes, sha256, status, scan_status, available_at)
     values ($1::uuid, 'evidence', $3, 'staff', 'standing', 'evidence_item', $1::uuid, 'internal', 'evidence:read',
       'application/pdf', 10, 1000, $2, 'available', 'clean', now())`,
    [fileId, hex64(fileId), `s/standing/test/${fileId}/sample.pdf`],
  );
  return fileId;
}

describe('standing.RecordDecision wired into the CommandEnvironment', () => {
  test('standing.kernel_record_decision_wired: a consequential command records a hash-chained DR and its event', async () => {
    await withRollback(async (h) => {
      await publishTaxonomy(h);
      const subjectId = crypto.randomUUID();
      const result = await h.command(RecordWithdraw, job(), { subjectId, reasoning: REASONING, inWriter: false });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.decisionRecordId).toMatch(/^dcr_/);
      expect(result.value.ref).toMatch(/^DR-\d{4}-\d{2}-\d{2}-\d{6}$/);
      const id = toUuid(result.value.decisionRecordId);
      const rows = await h.sql<{ producer_module: string; command_name: string; system_job: string; verifies: boolean }>(
        'app_system',
        'select producer_module, command_name, system_job, standing.dr_row_sha256(r) = r.row_sha256 as verifies from standing.decision_records r where id = $1',
        [id],
      );
      expect(rows[0]).toEqual({ producer_module: 'standing', command_name: 'standing.TestRecordWithdraw', system_job: 'standing.test_kernel', verifies: true });
      const events = await h.sql('app_system', "select 1 from platform.outbox_events where type = 'standing.decision.recorded' and decision_record_id = $1", [id]);
      expect(events).toHaveLength(1);
    });
  });

  test('standing.kernel_record_decision_wired: works inside ctx.asWriter too, and a retried execution id returns the same DR', async () => {
    await withRollback(async (h) => {
      await publishTaxonomy(h);
      const subjectId = crypto.randomUUID();
      const commandExecutionId = crypto.randomUUID();
      const first = await h.command(RecordWithdraw, job(), { subjectId, reasoning: REASONING, inWriter: true, commandExecutionId });
      const again = await h.command(RecordWithdraw, job(), { subjectId, reasoning: REASONING, inWriter: true, commandExecutionId });
      expect(first.ok && again.ok).toBe(true);
      if (!first.ok || !again.ok) return;
      expect(again.value.decisionRecordId).toBe(first.value.decisionRecordId);
    });
  });

  test('standing.kernel_guard_failure_is_a_result: a refused DR is an error Result and the transaction stays usable', async () => {
    await withRollback(async (h) => {
      await publishTaxonomy(h);
      const short = await h.command(RecordWithdraw, job(), { subjectId: crypto.randomUUID(), reasoning: 'Too short.', inWriter: false });
      expect(short.ok).toBe(false);
      if (!short.ok) expect(short.error.code).toBe('STANDING.REASONING_TOO_SHORT');
      const banned = await h.command(RecordWithdraw, job(), {
        subjectId: crypto.randomUUID(),
        reasoning: 'This decision is final and the account was deactivated after the internal check.',
        inWriter: false,
      });
      expect(banned.ok).toBe(false);
      if (!banned.ok) expect(banned.error.code).toBe('STANDING.BANNED_WORDS');
      const fine = await h.command(RecordWithdraw, job(), { subjectId: crypto.randomUUID(), reasoning: REASONING, inWriter: false });
      expect(fine.ok).toBe(true);
    });
  });

  test('standing.kernel_reason_code_not_current: a reason code outside the published taxonomy records no DR (fail closed)', async () => {
    await withRollback(async (h) => {
      await publishTaxonomy(h);
      const result = await h.command(RecordUnknownReason, job(), { subjectId: crypto.randomUUID(), reasoning: REASONING });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('STANDING.REASON_CODE_NOT_CURRENT');
      // Nothing was written: the DR, its text and its chain row roll back together (PLT-1).
      const rows = await h.sql('app_system', "select 1 from standing.decision_records where reason_code = 'REVIEW/not_in_any_published_version'");
      expect(rows).toHaveLength(0);
    });
  });

  test("standing.kernel_producer_fenced: a module cannot record another module's action", async () => {
    await withRollback(async (h) => {
      await publishTaxonomy(h);
      const result = await h.command(OpsRecordsStandingAction, systemActor('ops.test_kernel', crypto.randomUUID()), { subjectId: crypto.randomUUID() });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('STANDING.UNKNOWN_ACTION');
    });
  });

  test('standing.kernel_command_unbound: an environment that cannot name the recording command fails closed', async () => {
    await withRollback(async (h) => {
      await publishTaxonomy(h);
      const env = await h.environment(job());
      const result = await env.decisions.recordDecision({ action: 'REVIEW/withdraw', reasonCode: 'REVIEW/overturned', reasoning: REASONING, subject: { type: 'account_review', id: crypto.randomUUID() }, commitments: ['C4'] });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('STANDING.KERNEL_COMMAND_UNBOUND');
    });
  });

  test('standing.c4_action_requires_review_route (app side): a C4 action with evidence but no route is refused', async () => {
    await withRollback(async (h) => {
      await publishTaxonomy(h);
      const fileId = await evidenceFile(h);
      const attached = await h.command(Attach, job(), { fileId, mediaKind: 'document' });
      expect(attached.ok).toBe(true);
      if (!attached.ok) return;
      const result = await h.command(OpenWithoutRoute, job(), { subjectId: crypto.randomUUID(), evidenceItemId: attached.value.evidenceItemId });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('STANDING.REVIEW_ROUTE_REQUIRED');
    });
  });
});

describe('standing.AttachEvidence', () => {
  test('standing.attach_evidence_idempotent: one evidence item per clean file, hash copied from the file', async () => {
    await withRollback(async (h) => {
      const fileId = await evidenceFile(h);
      const first = await h.command(Attach, job(), { fileId, mediaKind: 'document' });
      const again = await h.command(Attach, job(), { fileId, mediaKind: 'document' });
      expect(first.ok && again.ok).toBe(true);
      if (!first.ok || !again.ok) return;
      expect(first.value.evidenceItemId).toMatch(/^evd_/);
      expect(again.value).toEqual({ evidenceItemId: first.value.evidenceItemId, isExisting: true });
      const rows = await h.sql<{ content_sha256: string }>('app_system', 'select content_sha256 from standing.evidence_items where id = $1', [toUuid(first.value.evidenceItemId)]);
      expect(rows[0]?.content_sha256).toBe(hex64(fileId));
    });
  });

  test('standing.attach_evidence_requires_description: an image without a description is refused', async () => {
    await withRollback(async (h) => {
      const fileId = await evidenceFile(h);
      const result = await h.command(Attach, job(), { fileId, mediaKind: 'image' });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('STANDING.DESCRIPTION_REQUIRED');
    });
  });

  test('standing.attach_evidence_file_not_found: an unknown file is refused', async () => {
    await withRollback(async (h) => {
      const result = await h.command(Attach, job(), { fileId: crypto.randomUUID(), mediaKind: 'document' });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe('STANDING.FILE_NOT_FOUND');
    });
  });
});
