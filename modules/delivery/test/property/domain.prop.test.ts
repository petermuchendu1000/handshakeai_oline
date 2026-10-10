import { describe, expect, test } from 'vitest';
import { lintSchema, piiLintPasses } from '../../src/domain/pii-lint';
import { buildManifest, canonicalJson, sha256OfCanonical } from '../../src/domain/canonical';
import { buildRow } from '../../src/domain/rows';

describe('delivery.pii_lint.rejects_identity_fields', () => {
  test('a row field named email or residence is forbidden', () => {
    expect(piiLintPasses({ pairwise: { fields: { item_id: {}, verdict: {}, email: {} } } }, {})).toBe(false);
    const findings = lintSchema({ pairwise: { fields: { country_of_residence: {} } } }, {});
    expect(findings.some((f) => f.field === 'country_of_residence')).toBe(true);
  });
  test('the allowlisted row contract passes', () => {
    expect(piiLintPasses({ pairwise: { fields: { item_id: {}, pantheons_item_id: {}, verdict: {}, contributors: {}, finalised_on: {} } } }, {})).toBe(true);
  });
});

describe('delivery.manifest.canonical_is_deterministic', () => {
  test('canonical JSON sorts keys so the signature is reproducible', () => {
    const a = buildManifest({ batchRef: 'BT-1', batchId: 'b', projectId: 'p', labOrgId: 'l', schemaVersion: '1.0.0', createdAt: '2026-01-01T00:00:00.000Z', datasheetSha256: 'x', signingKeyRef: 'art-2026', files: [{ path: 'b', role: 'data', sha256: '2', sizeBytes: 1, rows: 1, schemaVersion: '1', encryption: 'none' }, { path: 'a', role: 'data', sha256: '1', sizeBytes: 1, rows: 1, schemaVersion: '1', encryption: 'none' }] });
    expect(sha256OfCanonical(a)).toBe(sha256OfCanonical(buildManifest({ batchRef: 'BT-1', batchId: 'b', projectId: 'p', labOrgId: 'l', schemaVersion: '1.0.0', createdAt: '2026-01-01T00:00:00.000Z', datasheetSha256: 'x', signingKeyRef: 'art-2026', files: [{ path: 'a', role: 'data', sha256: '1', sizeBytes: 1, rows: 1, schemaVersion: '1', encryption: 'none' }, { path: 'b', role: 'data', sha256: '2', sizeBytes: 1, rows: 1, schemaVersion: '1', encryption: 'none' }] })));
    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
  });
});

describe('delivery.rows.finalised_on_is_date_only', () => {
  test('a timestamp is truncated to a date (C9, no time-on-task)', () => {
    const r = buildRow({ labItemId: 'x', pantheonsItemId: 'itm_1', verdictVersion: 1, briefType: 'pairwise', standard: { id: 's', version: '1', sha256: 'h' }, verdict: { pick: 'a' }, contributors: [{ rater: 'P-1', role: 'author', level: 'practitioner', attested: true }], reviewPath: 'referee', provenance: { content_source: 'practitioner_authored' }, finalisedOn: '2026-01-02T13:45:00Z' }, 'new', null);
    expect(r.ok && r.row.finalised_on).toBe('2026-01-02');
  });
  test('an empty verdict is rejected, never a silent skip', () => {
    const r = buildRow({ labItemId: 'x', pantheonsItemId: 'itm_1', verdictVersion: 1, briefType: 'pairwise', standard: { id: 's', version: '1', sha256: 'h' }, verdict: {}, contributors: [], reviewPath: 'referee', provenance: { content_source: 'practitioner_authored' }, finalisedOn: '2026-01-02' }, 'new', null);
    expect(r.ok).toBe(false);
  });
});
