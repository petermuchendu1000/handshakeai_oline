/**
 * The seeded jurisdiction list, in the shapes `vetting.ListJurisdictionEligibility` and
 * `vetting.CheckEligibility` return.
 *
 * M-13 answers from data rather than from a hard-coded list, which is right and is also why it 500ed: with no
 * database `runQuery` throws, and the page could not reach its own empty state. In a preview build it now answers
 * from `content/eligibility.json`.
 *
 * Only reachable under `COMMITMENT_GATES=claimed`, refused when `ENVIRONMENT=production`.
 *
 * The model is Mercor's, adopted deliberately (`research_notes/2026-10_competitor_eligibility.md`): the list is
 * finite and anything not on it is a no. `listed` carries that: a country in the file is a published row, and a
 * country that is not gets `not_possible` with no reason category, because we have not published one.
 */
import type { CheckEligibility, ListJurisdictionEligibility } from '@pantheons/contracts/vetting';
import type { z } from 'zod';
import seedJson from '../../../content/eligibility.json';
import { EligibilitySeedSchema, type EligibilitySeed } from '../../../content/schema';
import { previewBuild } from './commitments';

export type JurisdictionList = z.output<typeof ListJurisdictionEligibility.output>;
export type EligibilityAnswer = z.output<typeof CheckEligibility.output>;

export const eligibilitySeed: EligibilitySeed = EligibilitySeedSchema.parse(seedJson);

function answerOf(row: EligibilitySeed['rows'][number]): EligibilityAnswer & { countryName: string } {
  return {
    countryCode: row.countryCode,
    countryName: row.countryName,
    regionCode: null,
    listed: true,
    eligibility: row.eligibility,
    reasonCategory: row.reasonCategory,
    expectedOn: row.expectedOn,
    waitlistAllowed: row.waitlistAllowed,
    publicNoteKey: row.publicNoteKey,
    versionNo: eligibilitySeed.versionNo,
  };
}

/** The published rows, grouped, or null outside a preview build. */
export function previewJurisdictions(): JurisdictionList | null {
  if (!previewBuild()) return null;
  const of = (state: EligibilitySeed['rows'][number]['eligibility']) =>
    eligibilitySeed.rows
      .filter((r) => r.eligibility === state)
      .map(answerOf)
      .sort((a, b) => a.countryName.localeCompare(b.countryName, 'en'));
  return {
    eligible: of('eligible'),
    notYet: of('not_yet'),
    notPossible: of('not_possible'),
    // The picker offers every country we have published a row for, and nothing else: offering a country we
    // have said nothing about would invite the question this page is here to answer.
    countries: eligibilitySeed.rows
      .map((r) => ({ code: r.countryCode, name: r.countryName }))
      .sort((a, b) => a.name.localeCompare(b.name, 'en')),
  };
}

/**
 * One country's answer. A country with no published row is `not_possible` and `listed: false`: Mercor's rule,
 * which we adopted, is that the list is finite and silence is a no.
 */
export function previewEligibility(countryCode: string): EligibilityAnswer | null {
  if (!previewBuild()) return null;
  const row = eligibilitySeed.rows.find((r) => r.countryCode === countryCode);
  if (row) return answerOf(row);
  return {
    countryCode,
    regionCode: null,
    listed: false,
    eligibility: 'not_possible',
    reasonCategory: null,
    expectedOn: null,
    waitlistAllowed: false,
    publicNoteKey: 'note.unlisted',
    versionNo: eligibilitySeed.versionNo,
  };
}
