/**
 * The two pure rules the second half of module 10 added (L1; 33 §7.3): which access requirement is missing
 * (`iam.CheckPermission`, 10 §5.2) and the E-49 archive bytes (10 §4.8). Literals only — no clock, no database.
 */
import { describe, expect, test } from 'vitest';
import { ARCHIVE_README, archiveEntries, buildZipArchive, crc32, isSafeArchiveName } from '../../src/domain/archive';
import { permissionGap, type PermissionFacts } from '../../src/domain/permission';

/** Everything satisfied and allowed: each test below takes exactly one thing away. */
const allowedStaff: PermissionFacts = {
  actorKind: 'staff',
  allowed: true,
  permissionHeld: true,
  clientScopeCovers: true,
  fieldScopeCovers: true,
  projectScopeCovers: true,
  assuranceSatisfied: true,
  tenantMatches: true,
};

describe('permissionGap (10 §5.2 CheckPermission)', () => {
  test('an allowed answer is never given a missing requirement', () => {
    expect(permissionGap(allowedStaff)).toBe('none');
    // Even a nonsensical combination — allowed by the database but every fact false — reports `none`, because
    // `allowed` is the database's answer and this function never overrides it.
    expect(
      permissionGap({ ...allowedStaff, permissionHeld: false, clientScopeCovers: false, fieldScopeCovers: false, assuranceSatisfied: false }),
    ).toBe('none');
  });

  test('an anonymous caller is told to sign in, not that the permission is missing', () => {
    expect(permissionGap({ ...allowedStaff, actorKind: 'anonymous', allowed: false })).toBe('not_signed_in');
  });

  test('a practitioner and an API key are the wrong kind of actor for a role permission', () => {
    expect(permissionGap({ ...allowedStaff, actorKind: 'practitioner', allowed: false })).toBe('wrong_actor_kind');
    expect(permissionGap({ ...allowedStaff, actorKind: 'api_key', allowed: false })).toBe('wrong_actor_kind');
  });

  test('a lab member asking about another tenant is told the tenant, before anything else', () => {
    expect(permissionGap({ ...allowedStaff, actorKind: 'lab_member', allowed: false, tenantMatches: false, permissionHeld: false })).toBe('wrong_tenant');
  });

  test('each missing requirement is named', () => {
    expect(permissionGap({ ...allowedStaff, allowed: false, permissionHeld: false })).toBe('permission');
    expect(permissionGap({ ...allowedStaff, allowed: false, clientScopeCovers: false })).toBe('client_scope');
    expect(permissionGap({ ...allowedStaff, allowed: false, fieldScopeCovers: false })).toBe('field_scope');
    expect(permissionGap({ ...allowedStaff, actorKind: 'lab_member', allowed: false, projectScopeCovers: false })).toBe('project_scope');
    expect(permissionGap({ ...allowedStaff, allowed: false, assuranceSatisfied: false })).toBe('aal2');
  });

  test('`aal2` is reported only when it is the only gap left, so "step up and you are in" is never a lie', () => {
    // The scope does not reach the tenant AND the session is aal1: stepping up would not help, so the answer
    // names the scope. This is the ordering rule, and it is the reason the gap is computed rather than guessed.
    expect(permissionGap({ ...allowedStaff, allowed: false, clientScopeCovers: false, assuranceSatisfied: false })).toBe('client_scope');
  });

  test('every requirement satisfied and the database still refusing reports the permission, never `none`', () => {
    expect(permissionGap({ ...allowedStaff, allowed: false })).toBe('permission');
  });
});

describe('the E-49 archive (10 §4.8)', () => {
  test('entry names that could escape the archive are refused', () => {
    expect(isSafeArchiveName('parts/pay.json')).toBe(true);
    expect(isSafeArchiveName('/etc/passwd')).toBe(false);
    expect(isSafeArchiveName('../../secrets')).toBe(false);
    expect(isSafeArchiveName('parts\\pay.json')).toBe(false);
    expect(isSafeArchiveName('')).toBe(false);
    expect(() => buildZipArchive([{ name: '../escape', content: 'x' }])).toThrow(RangeError);
  });

  test('crc32 matches the known value for "123456789"', () => {
    // The standard CRC-32 check value: a wrong table or a wrong final xor shows up here and nowhere else.
    expect(crc32(new TextEncoder().encode('123456789')).toString(16)).toBe('cbf43926');
  });

  test('the bytes are a ZIP, carry every entry, and are the same every time', () => {
    const entries = archiveEntries({
      requestRef: '0192f3a0-0000-7000-8000-00000000d001',
      requestedAt: '2026-10-16T09:00:00.000Z',
      parts: [{ module: 'iam', json: '{}\n', fileIds: [] }],
    });
    expect(entries.map((e) => e.name)).toEqual(['README.txt', 'manifest.json', 'parts/iam.json']);
    const bytes = buildZipArchive(entries);
    expect([...bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    // End of central directory: the entry count is in both of its 16-bit fields.
    const eocd = bytes.length - 22;
    expect([...bytes.slice(eocd, eocd + 4)]).toEqual([0x50, 0x4b, 0x05, 0x06]);
    expect(bytes[eocd + 8]).toBe(entries.length);
    expect(bytes[eocd + 10]).toBe(entries.length);
    // Reproducible: no timestamp of the run is inside the file, so the sha256 stored on the request is a fact
    // about the archive rather than about when it was built.
    expect([...buildZipArchive(entries)]).toEqual([...bytes]);
  });

  test('the README states what is deliberately absent (C16 recipe protection, C15 retention)', () => {
    expect(ARCHIVE_README).toContain('not the item text');
    expect(ARCHIVE_README).toContain('retention schedule');
    // Never a commitment stated as live, and never an invented figure (CLAUDE.md principle 5).
    expect(ARCHIVE_README).not.toMatch(/\d+%/);
  });
});
