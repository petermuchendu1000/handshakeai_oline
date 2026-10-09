import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { canonicalV1, commitmentsCanonical, daysToSeal, daysToVerify, jcs, verifyDay, type DrRow } from '../../src/domain/chain';
import { receiptCommitsTo, dayStatusAfterRound, fromBase64, toBase64 } from '../../src/domain/anchoring';
import {
  bitcoinAttestations, bytesToHex, concat, der, encodeTimeStampRequest, hexToBytes, otsFile, OTS_BITCOIN_TAG, OTS_PENDING_TAG, OID_TST_INFO,
  parseDer, parseOtsFile, parseOtsTimestamp, parseTimeStampResponse, pendingAttestations, serializeOtsTimestamp, spliceUpgrade, tsrImprintMatches,
} from '../../src/domain/timestamping';
import { webSha256Hex } from '../../src/infra/crypto';
import { webSha256 } from '../../src/infra/anchor-providers';

const FIXTURE_DIGEST = '427f93cafd9cc19be6eec03e590c9c6cdf9f688a5eaf21fa8d72351e2b15fd05';
const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../fixtures/${name}`, import.meta.url)));

const row = (over: Partial<DrRow>): DrRow => ({
  id: '00000000-0000-7000-8000-000000000001', ref: 'DR-2026-10-08-000001', chain_day: '2026-10-08', chain_seq: 1, hash_version: 1, prev_sha256: '', row_sha256: '',
  action: 'REVIEW/withdraw', producer_module: 'standing', reason_code: 'REVIEW/overturned', reason_code_version_no: 1, actor_kind: 'system', actor_user_id: null,
  actor_role: null, actor_field_id: null, system_job: 'standing.test', api_key_id: null, proposed_by_rule_id: null, proposed_by_rule_version: null,
  authorised_by_dr_id: null, second_approver_user_id: null, second_approver_role: null, subject_type: 'account_review', subject_id: '00000000-0000-7000-8000-0000000000aa',
  subject_practitioner_id: null, lab_org_id: null, case_type: null, case_id: null, reasoning_sha256: 'a'.repeat(64), snapshot_sha256: null,
  snapshot_template_version_id: null, snapshot_channel: null, commitments: ['C5', 'C4'], review_route_type: null, review_sla_code: null, reverses_dr_id: null,
  reversal_kind: null, facts: { b: 1, a: [true, null, 'x'] }, facts_schema_version: 1, command_name: 'standing.TestRecordWithdraw',
  command_execution_id: '00000000-0000-7000-8000-0000000000bb', recorded_at: '2026-10-08T10:00:00.123456Z', ...over,
});

describe('standing.dr_canonical_v1 (TypeScript)', () => {
  test('nulls are \\N, fields joined by U+001F, commitments numeric order, facts in JCS', () => {
    const c = canonicalV1(row({}));
    const parts = c.split('\u001f');
    expect(parts).toHaveLength(39);
    expect(parts[9]).toBe('\\N');
    expect(parts[29]).toBe('C4,C5');
    expect(parts[34]).toBe('{"a":[true,null,"x"],"b":1}');
    expect(parts[38]).toBe('2026-10-08T10:00:00.123456Z');
  });
  test('JCS orders keys by UTF-16 code units and prints numbers like ECMAScript', () => {
    expect(jcs({ b: 1e21, a: 0.1, 'é': -0, A: 'x' })).toBe('{"A":"x","a":0.1,"b":1e+21,"é":0}');
    expect(commitmentsCanonical(['C10', 'C2', 'C1'])).toBe('C1,C2,C10');
  });
  test('standing.dr_chain_verifies (TypeScript verifier): a chained day verifies; an edited row is a row_mismatch', async () => {
    const genesis = await webSha256Hex('pantheons-dr-genesis:2026-10-08');
    const r1 = row({ prev_sha256: genesis });
    const r1h = { ...r1, row_sha256: await webSha256Hex(genesis + canonicalV1(r1)) };
    const r2 = row({ id: '00000000-0000-7000-8000-000000000002', ref: 'DR-2026-10-08-000002', chain_seq: 2, prev_sha256: r1h.row_sha256 });
    const r2h = { ...r2, row_sha256: await webSha256Hex(r2.prev_sha256 + canonicalV1(r2)) };
    const prevRoot = '0'.repeat(64);
    const day = { chain_day: '2026-10-08', dr_count: 2, last_row_sha256: r2h.row_sha256, prev_day_root_sha256: prevRoot, status: 'sealed',
      day_root_sha256: await webSha256Hex(`${prevRoot}2026-10-08${2}${r2h.row_sha256}`) };
    expect((await verifyDay(webSha256Hex, day, [r1h, r2h], prevRoot)).result).toBe('ok');
    expect((await verifyDay(webSha256Hex, day, [{ ...r1h, reason_code: 'REVIEW/upheld' }, r2h], prevRoot)).result).toBe('row_mismatch');
    expect((await verifyDay(webSha256Hex, day, [r1h], prevRoot)).result).toBe('gap');
    expect((await verifyDay(webSha256Hex, { ...day, day_root_sha256: 'f'.repeat(64) }, [r1h, r2h], prevRoot)).result).toBe('day_root_mismatch');
  });
});

describe('chain scheduling', () => {
  const now = Date.parse('2026-10-09T00:20:00Z');
  test('seals yesterday once the grace has passed, from the day after the last sealed day', () => {
    expect(daysToSeal({ lastSealed: '2026-10-06', earliestDrDay: '2026-10-01', nowMs: now, graceMinutes: 10, max: 31 })).toEqual(['2026-10-07', '2026-10-08']);
    expect(daysToSeal({ lastSealed: '2026-10-08', earliestDrDay: '2026-10-01', nowMs: now, graceMinutes: 10, max: 31 })).toEqual([]);
    expect(daysToSeal({ lastSealed: '2026-10-07', earliestDrDay: null, nowMs: Date.parse('2026-10-09T00:05:00Z'), graceMinutes: 10, max: 31 })).toEqual([]);
    expect(daysToSeal({ lastSealed: null, earliestDrDay: null, nowMs: now, graceMinutes: 10, max: 31 })).toEqual(['2026-10-08']);
    expect(daysToSeal({ lastSealed: null, earliestDrDay: '2026-10-07', nowMs: now, graceMinutes: 10, max: 31 })).toEqual(['2026-10-07', '2026-10-08']);
  });
  test('daily verification covers yesterday plus distinct sampled earlier days', () => {
    const plan = daysToVerify({ sealedDays: ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-08'], yesterday: '2026-10-08', sample: 2, pick: (n) => n - 1 });
    expect(plan[0]).toEqual({ day: '2026-10-08', runKind: 'daily' });
    expect(new Set(plan.map((p) => p.day)).size).toBe(3);
  });
});

describe('RFC 3161 (FreeTSA)', () => {
  test('the request is DER with the sha256 imprint, a nonce and certReq', () => {
    const req = encodeTimeStampRequest(hexToBytes(FIXTURE_DIGEST), Uint8Array.of(0x80, 1));
    const root = parseDer(req);
    expect(root.children.map((c) => c.tag)).toEqual([0x02, 0x30, 0x02, 0x01]);
    expect(bytesToHex(root.children[1]?.children[1]?.value ?? new Uint8Array())).toBe(FIXTURE_DIGEST);
    expect(Array.from(root.children[2]?.value ?? [])).toEqual([0x00, 0x80, 0x01]);
  });
  test('a live FreeTSA response (9 Oct 2026) parses: granted, imprint and genTime', () => {
    const parsed = parseTimeStampResponse(fixture('freetsa-sample.tsr'));
    expect(parsed.granted).toBe(true);
    expect(tsrImprintMatches(parsed, hexToBytes(FIXTURE_DIGEST))).toBe(true);
    expect(tsrImprintMatches(parsed, hexToBytes('0'.repeat(64)))).toBe(false);
    expect(parsed.genTime).toMatch(/^2026-10-09T10:43:34/);
    expect(receiptCommitsTo('freetsa_rfc3161', parsed.token as Uint8Array, FIXTURE_DIGEST)).toBe(true);
  });
});

describe('OpenTimestamps', () => {
  test('a live calendar answer (9 Oct 2026) has one pending attestation; the .ots file round-trips', async () => {
    const digest = hexToBytes(FIXTURE_DIGEST);
    const ts = parseOtsTimestamp(fixture('ots-calendar-pending.bin'));
    expect(bytesToHex(serializeOtsTimestamp(ts))).toBe(bytesToHex(fixture('ots-calendar-pending.bin')));
    const pending = await pendingAttestations(digest, ts, webSha256);
    expect(pending).toHaveLength(1);
    expect(pending[0]?.calendarUrl).toMatch(/^https:\/\//);
    const file = otsFile(digest, ts);
    expect(bytesToHex(parseOtsFile(file).digest)).toBe(FIXTURE_DIGEST);
    expect(receiptCommitsTo('opentimestamps', file, FIXTURE_DIGEST)).toBe(true);
    expect(receiptCommitsTo('opentimestamps', file, '1'.repeat(64))).toBe(false);
  });
  test('an upgrade replaces the pending attestation with the Bitcoin path', async () => {
    const digest = hexToBytes(FIXTURE_DIGEST);
    const ts = parseOtsTimestamp(fixture('ots-calendar-pending.bin'));
    const [pending] = await pendingAttestations(digest, ts, webSha256);
    const upgrade = [{ kind: 'op' as const, op: 0x08, arg: null, next: [{ kind: 'attestation' as const, tag: OTS_BITCOIN_TAG, payload: Uint8Array.of(0xc0, 0x84, 0x3d) }] }];
    const upgraded = await spliceUpgrade(digest, ts, pending?.commitment ?? new Uint8Array(), upgrade, webSha256);
    expect(bitcoinAttestations(upgraded)).toEqual([1_000_000]);
    expect(await pendingAttestations(digest, upgraded, webSha256)).toHaveLength(0);
    expect(OTS_PENDING_TAG).toHaveLength(8);
  });
});

describe('anchor outcomes', () => {
  test('a day is anchored when any provider committed, else failed; base64 round-trips', () => {
    expect(dayStatusAfterRound([{ ok: false }, { ok: true }])).toBe('anchored');
    expect(dayStatusAfterRound([{ ok: false }])).toBe('anchor_failed');
    const b = Uint8Array.of(0, 255, 1, 128);
    expect(Array.from(fromBase64(toBase64(b)))).toEqual(Array.from(b));
  });
  test('a synthetic token wrapping a TSTInfo commits to its imprint', () => {
    const tst = der(0x30, concat(der(0x02, [1]), der(0x06, [0x2a]), der(0x30, concat(der(0x30, der(0x06, [0x60])), der(0x04, hexToBytes(FIXTURE_DIGEST)))), der(0x02, [7]), der(0x18, new TextEncoder().encode('20261009104334Z'))));
    const token = der(0x30, concat(der(0x06, OID_TST_INFO), der(0xa0, der(0x04, tst))));
    expect(receiptCommitsTo('freetsa_rfc3161', token, FIXTURE_DIGEST)).toBe(true);
  });
});
