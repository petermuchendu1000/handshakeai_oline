/**
 * Registry shapes (20 §2.2): the `MetricComponents.v1` schema and the version fields a data owner writes on A-26.
 */
import { z } from 'zod';
import { AUDIENCES, PRIVACY_UNITS, VALUE_KINDS } from './disclosure';

export const METRIC_KEY = /^LG-[A-Z0-9]+(-[A-Z0-9]+)*$/;
export const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const GROUP_KEYS = ['work', 'pay', 'fair_endings', 'quality', 'delivery', 'operations', 'network'] as const;
export const SCOPE_TYPES = ['network', 'field', 'region_group', 'level', 'engagement_length_band', 'panel', 'project', 'lab'] as const;
export const PERIOD_TYPES = ['rolling_30d', 'week', 'month', 'quarter', 'project_to_date'] as const;
export const TARGET_DIRECTIONS = ['at_least', 'at_most', 'equal', 'none'] as const;
export const REFRESH_CADENCES = ['hourly', 'daily', 'weekly', 'quarterly_only'] as const;
export const COMMITMENT_ID = /^C([1-9]|1[0-9]|2[0-2])$/;

export const metricComponentSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  label: z.string().min(1).max(80),
  value_kind: z.enum(VALUE_KINDS),
  is_primary: z.boolean(),
});
export const metricComponentsV1 = z
  .array(metricComponentSchema)
  .min(1)
  .max(12)
  .refine((cs) => cs.filter((c) => c.is_primary).length === 1, 'exactly one primary component')
  .refine((cs) => new Set(cs.map((c) => c.key)).size === cs.length, 'component keys are unique');
export type MetricComponent = z.infer<typeof metricComponentSchema>;

export const versionFieldsSchema = z
  .object({
    plainDefinition: z.string().min(1).max(600),
    numerator: z.string().min(1).max(1000),
    denominator: z.string().max(1000).nullable().default(null),
    inclusionRules: z.string().min(1).max(2000),
    exclusionRules: z.string().min(1).max(2000),
    components: metricComponentsV1,
    unitLabel: z.string().min(1).max(40),
    privacyUnit: z.enum(PRIVACY_UNITS),
    minNPublic: z.number().int().min(1).nullable().default(null),
    minNLab: z.number().int().min(1).nullable().default(null),
    dominanceApplies: z.boolean().default(false),
    allowedScopes: z.array(z.enum(SCOPE_TYPES)).min(1),
    audiences: z.array(z.enum(AUDIENCES)).min(1),
    periodTypes: z.array(z.enum(PERIOD_TYPES)).min(1),
    isForecast: z.boolean().default(false),
    computationRef: z.string().regex(/^ledger\.fn_[a-z0-9_]+_v[0-9]+$/),
    sourceViews: z.array(z.string().regex(/^[a-z_]+\.rv_[a-z0-9_]+$/)).default([]),
    targetDirection: z.enum(TARGET_DIRECTIONS).default('none'),
    targetComponent: z.string().nullable().default(null),
    targetValueInt: z.number().int().nullable().default(null),
    targetValueDec: z.string().regex(/^-?\d+(\.\d+)?$/).nullable().default(null),
    refreshCadence: z.enum(REFRESH_CADENCES),
    methodVersionId: z.uuid(),
    changeNote: z.string().min(1).max(2000).nullable().default(null),
    effectiveFromQuarter: z.string().regex(/^\d{4}-Q[1-4]$/),
  })
  .refine((v) => v.targetDirection === 'none' ? v.targetValueInt === null && v.targetValueDec === null : v.targetComponent !== null && (v.targetValueInt === null) !== (v.targetValueDec === null), {
    message: 'a target names its component and exactly one value',
  })
  .refine((v) => v.targetComponent === null || v.components.some((c) => c.key === v.targetComponent), { message: 'target component must be a component' });
export type VersionFields = z.output<typeof versionFieldsSchema>;

/** The texts of a version that the public reads (lint scope). */
export function versionTexts(v: Pick<VersionFields, 'plainDefinition' | 'numerator' | 'denominator' | 'inclusionRules' | 'exclusionRules'>): string[] {
  return [v.plainDefinition, v.numerator, v.denominator ?? '', v.inclusionRules, v.exclusionRules].filter((s) => s.length > 0);
}

export function primaryComponent(components: readonly MetricComponent[]): MetricComponent {
  return components.find((c) => c.is_primary) ?? components[0]!;
}

/** Pay metrics need a finance approver as the second person (20 §3.2). */
export function isPayMetric(groupKey: string): boolean {
  return groupKey === 'pay';
}
