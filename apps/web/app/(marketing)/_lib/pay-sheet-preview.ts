/**
 * The seeded public pay sheet, in the shape `pay.GetPublicPaySheet` returns.
 *
 * M-10 is written to degrade already: every slot is filled only when the query answers, and the header says
 * "when no method is published yet the slots stay empty". What it could not survive is `runQuery` throwing,
 * which is what happens when there is no database to reach, so the page 500ed instead of showing its own
 * empty state. In a preview build it now falls back to this.
 *
 * Only reachable under `COMMITMENT_GATES=claimed`, which is refused when `ENVIRONMENT=production`.
 *
 * The ids the contract requires are minted here rather than stored, because a rate card id is a database row
 * id and inventing a convincing one in a content file invites somebody to search for it. They are derived from
 * the subject so they are stable between builds.
 */
import type { GetPublicPaySheet } from '@pantheons/contracts/pay';
import type { z } from 'zod';
import sheetJson from '../../../content/pay-sheet.json';
import { PaySheetSchema, type PaySheet } from '../../../content/schema';
import { previewBuild } from './commitments';

export type PublicPaySheet = z.output<typeof GetPublicPaySheet.output>;

export const paySheet: PaySheet = PaySheetSchema.parse(sheetJson);

const METHOD_ID = '00000000-0000-4000-8000-000000000010';
const METHOD_VERSION_ID = '00000000-0000-4000-8000-000000000011';

/** A stable uuid per seeded row, so nothing moves between builds and nothing looks like a real row id. */
function seededId(index: number, offset: number): string {
  return `00000000-0000-4000-8000-${String(offset + index).padStart(12, '0')}`;
}

export function previewPaySheet(): PublicPaySheet | null {
  if (!previewBuild()) return null;
  const m = paySheet.method;
  return {
    method: {
      rateMethodVersionId: METHOD_VERSION_ID,
      versionNo: m.versionNo,
      effectiveFromAt: m.effectiveFromAt,
      locationPolicy: m.locationPolicy,
      overrunCapKind: m.overrunCapKind,
      overrunCapMultipleBps: m.overrunCapMultipleBps,
      protectedPremiumBps: m.protectedPremiumBps,
      changelog: m.changelog,
      cards: m.cards.map((c, i) => ({
        rateCardId: seededId(i, 100),
        rateMethodId: METHOD_ID,
        rateMethodVersionId: METHOD_VERSION_ID,
        versionNo: m.versionNo,
        paySubject: c.paySubject,
        // A public card is the rate for work that is the same whatever your field, so it names neither.
        fieldId: null,
        level: null,
        payLocationGroup: 'global',
        rateMinor: String(c.rateMinor),
        rateUnit: c.rateUnit,
        currency: 'USD',
        estimateMinSeconds: c.estimateMinSeconds,
        estimateMaxSeconds: c.estimateMaxSeconds,
        capSeconds: null,
        overrunCapKind: m.overrunCapKind,
        overrunCapMultipleBps: m.overrunCapMultipleBps,
        protectedPremiumBps: m.protectedPremiumBps,
      })),
    },
    schedule: {
      cadence: paySheet.schedule.cadence,
      cutoffWeekday: paySheet.schedule.cutoffWeekday,
      cutoffTimeUtc: paySheet.schedule.cutoffTimeUtc,
      payDayOffsetBusinessDays: paySheet.schedule.payDayOffsetBusinessDays,
      referenceTimeZone: paySheet.schedule.referenceTimeZone,
      methodChangeHoldHours: paySheet.schedule.methodChangeHoldHours,
      upcoming: paySheet.schedule.upcoming.map((u, i) => ({
        cycleId: seededId(i, 200),
        periodStartAt: u.periodStartAt,
        cutoffAt: u.cutoffAt,
        scheduledPayOn: u.scheduledPayOn,
        sendNotBeforeAt: u.sendNotBeforeAt,
        status: u.status,
      })),
    },
    rails: paySheet.rails.map((r, i) => ({
      payRailId: seededId(i, 300),
      countryCode: r.countryCode,
      rail: r.rail,
      sourceCurrency: 'USD',
      payoutCurrency: r.payoutCurrency,
      fee: null,
      feeBorneBy: r.feeBorneBy,
      speedMinBusinessDays: r.speedMinBusinessDays,
      speedMaxBusinessDays: r.speedMaxBusinessDays,
      priority: i + 1,
      status: 'active',
      retireOn: null,
    })),
  };
}
