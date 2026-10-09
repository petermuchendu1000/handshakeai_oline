import { isParameterKey } from '@pantheons/kernel';
import { describe, expect, test } from 'vitest';
import { parseKernelFailure, STANDING_ERRORS } from '../../src/domain/errors';
import { actorRoleOf, checkReasoningLength, isGuardFailure, lintReasoning, parseProposedByRule, reasoningMinCharsKey, toKernelSqlInput } from '../../src/domain/record-decision';
import { attachEvidenceInputSchema, toAttachEvidenceSqlInput } from '../../src/domain/attach-evidence';

const staff = { kind: 'staff', userId: '00000000-0000-7000-8000-000000000001', staffRoles: ['ts_lead'], sessionId: '00000000-0000-7000-8000-000000000002', correlationId: '00000000-0000-7000-8000-000000000003', locale: 'en-GB', timeZone: 'UTC' } as const;

describe('RecordDecision guards outside the database', () => {
  test('standing.banned_words_in_reasoning: Standing wording rules apply to C4 families; staff-only families get the all-strings list', () => {
    expect(lintReasoning({ action: 'REVIEW/decide_appeal', reasoning: 'This is final.', snapshot: undefined })?.error).toBe(STANDING_ERRORS.bannedWords);
    expect(lintReasoning({ action: 'RATE/publish', reasoning: 'The final rate card for the panel.', snapshot: undefined })).toBeNull();
    expect(lintReasoning({ action: 'RATE/publish', reasoning: 'Rates for every contributor.', snapshot: undefined })?.details).toEqual({ terms: ['contributor'] });
    expect(lintReasoning({ action: 'ENG-END/notice', reasoning: 'Each task was reviewed.', snapshot: { templateVersionId: 'x', channel: 'page', text: 't', sha256: 'a'.repeat(64) } })).not.toBeNull();
  });
  test('the per-family minimum is a parameter key the platform accepts; a missing override leaves the database floor', () => {
    expect(reasoningMinCharsKey('ENG-END/notice')).toBe('standing.reasoning_min_chars.eng_end');
    expect(isParameterKey(reasoningMinCharsKey('ENG-END/notice'))).toBe(true);
    expect(checkReasoningLength('short', null)).toBeNull();
    expect(checkReasoningLength('  short  ', 10)?.error).toBe(STANDING_ERRORS.reasoningTooShort);
  });
  test('proposedByRule is <id>@<version>', () => {
    expect(parseProposedByRule(undefined)).toBeNull();
    expect(parseProposedByRule('matching.skip@3')).toEqual({ id: 'matching.skip', version: '3' });
    expect(parseProposedByRule('nover')).toBe('invalid');
  });
  test('the SQL input names the recording command, converts typed IDs and keeps the staff role only when unambiguous', () => {
    const out = toKernelSqlInput({
      input: { action: 'REVIEW/withdraw', reasonCode: 'REVIEW/overturned', reasoning: 'r', subject: { type: 'account_review', id: 'arv_01J9ZZZZZZZZZZZZZZZZZZZZZZ' }, commitments: ['C4'] },
      actor: staff, recording: { module: 'standing', command: 'standing.WithdrawAccountReview' }, commandExecutionId: '00000000-0000-7000-8000-0000000000ee', release: 'abc',
    });
    expect(isGuardFailure(out)).toBe(false);
    const o = out as Record<string, unknown>;
    expect(o['producerModule']).toBe('standing');
    expect(o['commandName']).toBe('standing.WithdrawAccountReview');
    expect((o['subject'] as { id: string }).id).toMatch(/^[0-9a-f-]{36}$/);
    expect((o['actor'] as { role: string }).role).toBe('ts_lead');
    expect(o['locale']).toBe('en');
    expect(actorRoleOf({ ...staff, staffRoles: ['ts_lead', 'appeals_reviewer'] })).toBeNull();
  });
  test('kernel SQL failures map to documented codes and categories', () => {
    expect(parseKernelFailure('STANDING.EVIDENCE_REQUIRED')?.spec).toEqual(STANDING_ERRORS.evidenceRequired);
    expect(parseKernelFailure('STANDING.CHAIN_DAY_SEALED: chain day 2026-10-08 is sealed')?.detail).toContain('2026-10-08');
    expect(parseKernelFailure('duplicate key value')).toBeNull();
  });
});

describe('AttachEvidence input', () => {
  test('captured by the actor; system jobs capture as system; lab members cannot capture', () => {
    const input = attachEvidenceInputSchema.parse({ fileId: '00000000-0000-7000-8000-000000000009', source: 'ts_case', mediaKind: 'document' });
    expect((toAttachEvidenceSqlInput(input, staff) as { capturedBy: unknown }).capturedBy).toEqual({ kind: 'staff', userId: staff.userId });
    expect(toAttachEvidenceSqlInput(input, { kind: 'lab_member', userId: staff.userId, labOrgId: staff.userId, correlationId: staff.correlationId, locale: 'en', timeZone: 'UTC' })).toBeNull();
    expect(attachEvidenceInputSchema.safeParse({ ...input, source: 'rumour' }).success).toBe(false);
  });
});
