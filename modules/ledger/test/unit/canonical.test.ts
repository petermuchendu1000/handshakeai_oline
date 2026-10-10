/** Canonical JSON serialiser (20 §2.2): deterministic, key-sorted, numbers as strings (LED-4, LED-11). */
import { describe, expect, test } from 'vitest';
import { canonicalJson, canonicalSnapshot } from '../../src/domain/canonical';

describe('canonicalJson', () => {
  test('sorts object keys', () => expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":"2","b":"1"}'));
  test('is stable across key order', () => expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 })));
  test('numbers and bigints are decimal strings', () => expect(canonicalJson({ n: 10n, m: 3 })).toBe('{"m":"3","n":"10"}'));
  test('null and booleans', () => expect(canonicalJson({ a: null, b: true })).toBe('{"a":null,"b":true}'));
  test('omits undefined', () => expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":"1"}'));
  test('arrays keep order', () => expect(canonicalJson([3, 1, 2])).toBe('["3","1","2"]'));
});

describe('canonicalSnapshot', () => {
  const a = { metric_key: 'LG-A', scope_type: 'network', scope_key: 'all', component: 'value', period_start: '2026-01-01', value_int: '5', n: 30 };
  const b = { metric_key: 'LG-B', scope_type: 'field', scope_key: 'f1', component: 'value', period_start: '2026-01-01', value_int: '7', n: 40 };
  test('orders cells by (key, scope_type, scope_key, component, period_start)', () => {
    expect(canonicalSnapshot([b, a])).toBe(canonicalSnapshot([a, b]));
  });
  test('the same cells hash to the same string regardless of input order', () => {
    expect(canonicalSnapshot([a, b]).startsWith('[{"component":"value","metric_key":"LG-A"')).toBe(true);
  });
});
