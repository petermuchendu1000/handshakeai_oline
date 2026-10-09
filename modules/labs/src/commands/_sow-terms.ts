/** The SOW term columns as command input (13 §2.2 `sow_versions`) and the conversion to the repository shape. */
import { z } from 'zod';
import { BILLING_CADENCES, MONITORING_POLICIES, PAY_SHARE_DISCLOSURES, PRICE_MODELS, WIND_DOWN_BILLING } from '../domain/enums';
import { unitPricesSchema } from '../domain/billing';
import type { SowTerms } from '../infra/sow-repo';

const minor = z.union([z.string().regex(/^\d+$/), z.number().int().nonnegative()]).transform((v) => BigInt(v));
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const sowTermsInput = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/),
  priceModel: z.enum(PRICE_MODELS),
  unitPrices: unitPricesSchema.default({}),
  priceTotalMinor: minor.nullable().default(null),
  priceRangeMinMinor: minor.nullable().default(null),
  priceRangeMaxMinor: minor.nullable().default(null),
  pilotPriceMinor: minor.nullable().default(null),
  minimumCommitmentMinor: minor.nullable().default(null),
  billingCadence: z.enum(BILLING_CADENCES).default('monthly'),
  paymentTermsDays: z.number().int().min(1).max(180),
  plannedItemsCount: z.number().int().nonnegative().nullable().default(null),
  plannedStartOn: date.nullable().default(null),
  plannedEndOn: date.nullable().default(null),
  agreementTargetBps: z.number().int().min(0).max(10000).nullable().default(null),
  reviewDepthBps: z.number().int().min(1000).max(10000).nullable().default(null),
  acceptanceCriteria: z.record(z.string(), z.unknown()).default({}),
  autoAcceptDays: z.number().int().min(1).nullable().default(null),
  deliverySchedule: z.array(z.record(z.string(), z.unknown())).default([]),
  securityTier: z.enum(['standard', 'restricted']),
  contentRetentionDays: z.number().int().min(1).max(3650),
  breachNoticeHours: z.number().int().min(1).max(720),
  practitionerNoticeDays: z.number().int().min(0).max(365),
  monitoringPolicy: z.enum(MONITORING_POLICIES).default('output_only'),
  hasProtectedAssignments: z.boolean().default(false),
  labEndingNoticeDays: z.number().int().min(0).max(365),
  windDownBilling: z.enum(WIND_DOWN_BILLING).default('absorbed'),
  payShareDisclosure: z.enum(PAY_SHARE_DISCLOSURES).default('not_shown'),
  payShareBps: z.number().int().min(0).max(10000).nullable().default(null),
  payShareBandMinBps: z.number().int().min(0).max(10000).nullable().default(null),
  payShareBandMaxBps: z.number().int().min(0).max(10000).nullable().default(null),
  reworkAtOurCost: z.boolean().default(true),
  requiredLabSignatures: z.number().int().min(1).max(5).default(1),
});
export type SowTermsInput = z.output<typeof sowTermsInput>;

/** Inputs of the projection-mode wind-down estimate (13 §4.3 item 1, R-103). */
export const windDownProjectionInput = z.object({
  plannedPanelSize: z.number().int().min(1).max(10000),
  expectedHoursPerWeek: z.number().int().min(1).max(80),
  plannedRateMinor: minor,
});

export function toRepoTerms(t: SowTermsInput, windDownEstimateMinor: bigint | null): SowTerms {
  return {
    currency: t.currency, price_model: t.priceModel, unit_prices: t.unitPrices as Record<string, unknown>, price_total_minor: t.priceTotalMinor,
    price_range_min_minor: t.priceRangeMinMinor, price_range_max_minor: t.priceRangeMaxMinor, pilot_price_minor: t.pilotPriceMinor,
    minimum_commitment_minor: t.minimumCommitmentMinor, billing_cadence: t.billingCadence, payment_terms_days: t.paymentTermsDays,
    planned_items_count: t.plannedItemsCount, planned_start_on: t.plannedStartOn, planned_end_on: t.plannedEndOn, agreement_target_bps: t.agreementTargetBps,
    review_depth_bps: t.reviewDepthBps, acceptance_criteria: t.acceptanceCriteria, auto_accept_days: t.autoAcceptDays, delivery_schedule: t.deliverySchedule,
    security_tier: t.securityTier, content_retention_days: t.contentRetentionDays, breach_notice_hours: t.breachNoticeHours,
    practitioner_notice_days: t.practitionerNoticeDays, monitoring_policy: t.monitoringPolicy, has_protected_assignments: t.hasProtectedAssignments,
    lab_ending_notice_days: t.labEndingNoticeDays, wind_down_billing: t.windDownBilling, wind_down_estimate_minor: windDownEstimateMinor,
    pay_share_disclosure: t.payShareDisclosure, pay_share_bps: t.payShareBps, pay_share_band_min_bps: t.payShareBandMinBps,
    pay_share_band_max_bps: t.payShareBandMaxBps, rework_at_our_cost: t.reworkAtOurCost, required_lab_signatures: t.requiredLabSignatures,
  };
}
