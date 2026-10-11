/**
 * Time zones in module 14 (14 §4.7, §8), and why the two rules are not one.
 *
 * A zone validated only as a non-empty string is a value the type system accepts and `Intl` rejects:
 * `Intl.DateTimeFormat` **throws `RangeError`** rather than returning anything, so one unresolvable zone takes
 * out a whole server-rendered page for the single person who holds it. Staffing has both kinds of site:
 *
 *  - `offerTermsSchema.dates.timeZone` is part of a hashed, append-only contract snapshot, and it refuses.
 *  - the shapes in `infra/external` are answers read back out of *other* modules' storage, and they coerce,
 *    because a refusal there would stop every offer and every match run on data staffing did not write.
 */
import { timeZoneOrUtc } from '@pantheons/kernel';
import { describe, expect, test } from 'vitest';
import { changedFields, offerTermsSchema } from '../../src/domain/offers';
import { engagementTermsSchema, matchingFactsSchema } from '../../src/infra/external';
import { terms } from '../fixtures/domain';

const DEAD_ZONES = ['Europe/Kyiv_Oblast', 'Mars/Olympus_Mons', 'Atlantis'] as const;

describe('staffing time zones', () => {
  test('the bare rule these sites carried accepted zones Intl throws on', () => {
    for (const zone of DEAD_ZONES) {
      expect(zone.length).toBeGreaterThan(0); // all `z.string().min(1)` ever asked
      expect(() => new Intl.DateTimeFormat('en', { timeZone: zone })).toThrow(RangeError);
      // And the throw is not confined to formatting: every notice date is counted in this zone.
      expect(() => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric' }).formatToParts(new Date())).toThrow(RangeError);
    }
  });

  test('OfferTerms refuses a zone the offer cannot be read in', () => {
    // A real zone round-trips, so the refusal below is about the zone and nothing else in the snapshot.
    expect(offerTermsSchema.safeParse(terms()).success).toBe(true);
    for (const zone of DEAD_ZONES) {
      const parsed = offerTermsSchema.safeParse(terms({ dates: { startOn: '2026-11-02', plannedEndOn: null, timeZone: zone } }));
      expect(parsed.success, zone).toBe(false);
      expect(parsed.success === false && parsed.error.issues.map((i) => i.path.join('.'))).toContain('dates.timeZone');
    }
  });

  test('coercing here would have reported a term change nobody made', () => {
    // Why this one site refuses while the boundary coerces: `accept-offer`, `revise-offer` and `send-offers`
    // parse a *stored* snapshot back, and `changedFields` compares what comes back against the next revision.
    // Below is what a coercing rule would have produced on a row holding a zone IANA has since dropped.
    const stored = terms({ dates: { startOn: '2026-11-02', plannedEndOn: null, timeZone: 'Atlantis' } });
    const asACoercingRuleWouldRead = { ...stored, dates: { ...stored.dates, timeZone: timeZoneOrUtc(stored.dates.timeZone) } };
    expect(asACoercingRuleWouldRead.dates.timeZone).toBe('UTC');
    // The practitioner would have been shown this on E-17, over a revision that changed only the rate.
    expect(changedFields(stored, asACoercingRuleWouldRead)).toContain('dates.timeZone');
    // So the snapshot refuses instead, and the stored bytes are never edited by a read.
    expect(offerTermsSchema.safeParse(stored).success).toBe(false);
    expect(stored.dates.timeZone).toBe('Atlantis');
  });

  test('13 engagement terms coerce: an inherited zone must not stop an offer being composed', () => {
    expect(engagementTermsSchema.shape.timeZone.parse('Europe/London')).toBe('Europe/London');
    for (const zone of DEAD_ZONES) expect(engagementTermsSchema.shape.timeZone.parse(zone)).toBe('UTC');
    // Which is what makes the refusal above unreachable on the compose path: `baseTerms` only ever sees a
    // zone this schema has already resolved.
    for (const zone of DEAD_ZONES) {
      expect(() => new Intl.DateTimeFormat('en', { timeZone: engagementTermsSchema.shape.timeZone.parse(zone) })).not.toThrow();
    }
  });

  test("11 matching facts coerce but keep `null`, because `null` means \"not stated\"", () => {
    expect(matchingFactsSchema.shape.timeZone.parse(null)).toBeNull();
    expect(matchingFactsSchema.shape.timeZone.parse('Europe/London')).toBe('Europe/London');
    for (const zone of DEAD_ZONES) expect(matchingFactsSchema.shape.timeZone.parse(zone)).toBe('UTC');
  });
});
