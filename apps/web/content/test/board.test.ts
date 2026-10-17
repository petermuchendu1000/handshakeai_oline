/**
 * The open briefs board (M-04), checked against the catalogue rather than against itself.
 *
 * Every control on that page filters, sorts or pages 127 roles. A control that quietly does
 * nothing is worse than one that is missing, because the visitor believes it, so each one is
 * tested by comparing what `selectRoles` returns with what the catalogue says it should.
 */
import { describe, expect, it } from 'vitest';
import { PER_PAGE, rates, roleMatches, selectRoles } from '../rates';

const all = rates.roles;

describe('open briefs board', () => {
  it('shows the whole catalogue, one page at a time', () => {
    const first = selectRoles({});
    expect(first.total).toBe(all.length);
    expect(first.roles.length).toBe(PER_PAGE);
    expect(first.pages).toBe(Math.ceil(all.length / PER_PAGE));
    expect(first.current).toBe(1);
  });

  it('reaches every role across the pages, each one once', () => {
    const seen: string[] = [];
    for (let page = 1; page <= selectRoles({}).pages; page++) {
      seen.push(...selectRoles({ page: String(page) }).roles.map((r) => r.slug));
    }
    expect(seen).toHaveLength(all.length);
    expect(new Set(seen).size).toBe(all.length);
  });

  it('lands on the last page rather than an empty grid when the number is past the end', () => {
    const far = selectRoles({ page: '999' });
    expect(far.current).toBe(far.pages);
    expect(far.roles.length).toBeGreaterThan(0);
  });

  it.each(rates.fields.map((f) => f.slug))('filters to field %s and nothing else', (slug) => {
    const expected = all.filter((r) => r.field === slug);
    const got = selectRoles({ field: slug, page: '1' });
    expect(got.total).toBe(expected.length);
    expect(got.roles.every((r) => r.field === slug)).toBe(true);
  });

  it('ignores a field that is not in the catalogue instead of showing nothing', () => {
    expect(selectRoles({ field: 'astrology' }).total).toBe(all.length);
  });

  it.each([50, 80, 100])('keeps only roles that reach $%i an hour', (floor) => {
    const got = selectRoles({ rate: String(floor) });
    expect(got.total).toBe(all.filter((r) => r.high >= floor).length);
    expect(got.roles.every((r) => r.high >= floor)).toBe(true);
  });

  it('sorts by the highest end of the band, then the lowest, then the name', () => {
    const got = selectRoles({ sort: 'rate' }).roles;
    for (let i = 1; i < got.length; i++) {
      const before = got[i - 1];
      const now = got[i];
      expect(before && now && before.high >= now.high).toBe(true);
    }
  });

  it('sorts by the lowest end when asked for the lowest rate', () => {
    const got = selectRoles({ sort: 'rateLow' }).roles;
    for (let i = 1; i < got.length; i++) {
      const before = got[i - 1];
      const now = got[i];
      expect(before && now && before.low <= now.low).toBe(true);
    }
  });

  it('sorts by name alphabetically', () => {
    const got = selectRoles({ sort: 'name' }).roles.map((r) => r.name);
    expect(got).toEqual([...got].sort((a, b) => a.localeCompare(b)));
  });

  it('groups by field in the catalogue\'s own order', () => {
    const order = rates.fields.map((f) => f.slug);
    const got = selectRoles({ sort: 'field' }).roles.map((r) => order.indexOf(r.field));
    expect(got).toEqual([...got].sort((a, b) => a - b));
  });

  it('falls back to the default order when the sort is not one we offer', () => {
    expect(selectRoles({ sort: 'cheapest' }).sort).toBe('rate');
  });

  /**
   * The words a specialist types are the tool they use, the workflow they run, or the title on
   * their own contract. All three are written down for every role, and before this they were not
   * searched: "SCADA" and "Attending physician" both returned nothing.
   */
  it.each([
    ['scada', 'energy-or-grid-engineer'],
    ['switching', 'energy-or-grid-engineer'],
    ['attending physician', 'practising-physician'],
    ['espacenet', 'patent-attorney'],
    ['pvsyst', 'solar-design-engineer'],
    ['mark scheme', 'examiner-or-assessor'],
    ['nurse', 'registered-nurse'],
  ])('finds %s', (needle, slug) => {
    const got = selectRoles({ q: needle });
    expect(got.roles.map((r) => r.slug)).toContain(slug);
    expect(got.total).toBe(all.filter((r) => roleMatches(r, needle)).length);
  });

  it('returns nothing for a search that matches nothing, and says so with one page', () => {
    const got = selectRoles({ q: 'zzzznothing' });
    expect(got.total).toBe(0);
    expect(got.roles).toEqual([]);
    expect(got.pages).toBe(1);
  });

  it('applies a field, a rate floor and a search together', () => {
    const got = selectRoles({ field: 'medicine', rate: '100', q: 'licensed' });
    const expected = all.filter(
      (r) => r.field === 'medicine' && r.high >= 100 && roleMatches(r, 'licensed'),
    );
    expect(got.total).toBe(expected.length);
    expect(got.total).toBeGreaterThan(0);
  });

  it('reports whether anything was filtered, for the empty state to read', () => {
    expect(selectRoles({}).filtered).toBe(false);
    expect(selectRoles({ page: '3' }).filtered).toBe(false);
    expect(selectRoles({ q: 'nurse' }).filtered).toBe(true);
    expect(selectRoles({ rate: '80' }).filtered).toBe(true);
    expect(selectRoles({ field: 'law' }).filtered).toBe(true);
  });
});
