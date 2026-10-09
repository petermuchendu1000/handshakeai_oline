import { auditRecordFor, type ActorContext } from '@pantheons/kernel';
import { describe, expect, test } from 'vitest';
import { PgTransaction, pgAuditRecorder } from '../src/index';

const U = '0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e55';
const C = '0192f1c4-7a3e-7c21-9b8e-2f6d0c1a9e57';
const actor: ActorContext = { kind: 'staff', userId: U, staffRoles: [], sessionId: C, aal: 'aal2', correlationId: C, locale: 'en', timeZone: 'UTC' };

describe('pgAuditRecorder (26 §4.6)', () => {
  test('calls platform.record_audit with named parameters and returns the row id', async () => {
    const calls: { text: string; values: unknown[] }[] = [];
    const sql = Object.assign(
      (strings: TemplateStringsArray, ...values: unknown[]) => {
        calls.push({ text: strings.join('?'), values });
        return Promise.resolve([{ id: C }]);
      },
      { json: (v: unknown) => ({ json: v }) },
    );
    const tx = new PgTransaction(sql as never, actor, 'writer_iam', 'authenticated');
    const id = await pgAuditRecorder.recordAudit(tx, auditRecordFor(actor, { action: 'view', objectType: 'access_grant', objectId: U, labOrgId: U, clientVisibility: 'visible' }));
    expect(id).toBe(C);
    expect(calls[0]?.text).toContain('platform.record_audit(');
    expect(calls[0]?.text).toContain('p_client_visibility =>');
    expect(calls[0]?.values).toContain('view');
    expect(calls[0]?.values).toContain('staff');
    expect(calls[0]?.values).toContain('visible');
  });
});
