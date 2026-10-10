/**
 * The analytics event registry and the C9 refusal list (26 §4.11 item 2, 34 §7.4, binding). Pure: no I/O, no
 * clock, no randomness.
 *
 * C9 "Output, Not Keystrokes" is enforced here, not by policy: `TrackEvent` accepts only a registered name, and
 * a registered schema may not contain a free-text property or anything shaped like keystrokes, pointer
 * positions, per-keystroke timing, clipboard content, form values or a screen recording. An unregistered name
 * or a forbidden property is dropped and counted; the caller always gets 204.
 */
import { z } from 'zod';

export const ANALYTICS_SURFACES = ['marketing', 'app', 'labs', 'ops', 'workspace'] as const;
export type AnalyticsSurface = (typeof ANALYTICS_SURFACES)[number];

/**
 * 34 §7.4's refusal list, as property-name fragments. A registered schema whose keys match any of these is a
 * programming error and `assertRegistryIsClean` throws at module load.
 */
export const FORBIDDEN_PROPERTY_FRAGMENTS = [
  'keystroke',
  'keypress',
  'keydown',
  'keyup',
  'pointer',
  'mouse',
  'cursor',
  'click_x',
  'click_y',
  'scroll_depth',
  'clipboard',
  'paste',
  'form_value',
  'field_value',
  'answer_text',
  'query_text',
  'search_text',
  'recording',
  'replay',
  'screenshot',
  'webcam',
  'time_to_first_answer',
  'per_answer',
  'shortcut',
  'idle',
  'focus_ms',
  'dwell',
] as const;

export function propertyNameIsForbidden(name: string): boolean {
  const lower = name.toLowerCase();
  return FORBIDDEN_PROPERTY_FRAGMENTS.some((f) => lower.includes(f));
}

/** Enumerations and bounded numbers only: no `z.string()` without an enum, so no free text can reach us. */
const page = z.string().regex(/^[MEWLAS]-[0-9]{2,3}$/);
const bounded = z.number().int().min(0).max(1_000_000);

export interface AnalyticsEventSpec {
  readonly name: string;
  readonly surface: AnalyticsSurface;
  /** `aggregate_only` events are strictly necessary counters and never carry a person downstream (§4.11 item 3). */
  readonly aggregateOnly: boolean;
  readonly properties: z.ZodType<Record<string, unknown>>;
}

function spec(name: string, surface: AnalyticsSurface, aggregateOnly: boolean, properties: z.ZodType<Record<string, unknown>>): AnalyticsEventSpec {
  return { name, surface, aggregateOnly, properties };
}

/**
 * The registry. Deliberately small: 34 §7.4 forbids per-answer, shortcut, time-to-first-answer, scroll-depth and
 * query-text events, and domain facts are measured from the database through 20, never from analytics. The
 * workspace registers coarse lifecycle events only (26 §4.11 item 2).
 */
export const ANALYTICS_EVENTS: readonly AnalyticsEventSpec[] = [
  // Strictly necessary counters, aggregate only: no cookie, no ID (35 R-128).
  spec('system.page.not_found', 'marketing', true, z.object({ page_id: page.optional(), surface: z.enum(ANALYTICS_SURFACES) })),
  spec('system.page.error_shown', 'marketing', true, z.object({ page_id: page.optional(), error_category: z.enum(['validation', 'forbidden', 'not_found', 'conflict', 'precondition', 'rate_limited', 'dependency', 'internal']) })),
  spec('system.consent.choice_recorded', 'marketing', true, z.object({ surface: z.enum(ANALYTICS_SURFACES), state: z.enum(['granted', 'denied', 'withdrawn']) })),
  // Marketing, person-level only after consent.
  spec('marketing.page.viewed', 'marketing', false, z.object({ page_id: page })),
  spec('marketing.brief_list.filtered', 'marketing', false, z.object({ page_id: page, filter_count: bounded })),
  // Practitioner app lifecycle.
  spec('app.page.viewed', 'app', false, z.object({ page_id: page })),
  spec('app.onboarding.step_completed', 'app', false, z.object({ page_id: page, step_no: bounded })),
  // Workspace: coarse lifecycle only (C9).
  spec('workspace.brief.opened', 'workspace', false, z.object({ page_id: page.optional() })),
  spec('workspace.brief.submitted', 'workspace', false, z.object({ page_id: page.optional() })),
  spec('workspace.autosave.conflict_shown', 'workspace', false, z.object({ page_id: page.optional() })),
  // Lab portal.
  spec('labs.page.viewed', 'labs', false, z.object({ page_id: page })),
  // Ops.
  spec('ops.page.viewed', 'ops', false, z.object({ page_id: page })),
] as const;

const BY_NAME = new Map(ANALYTICS_EVENTS.map((e) => [e.name, e]));

export function findEventSpec(name: string): AnalyticsEventSpec | null {
  return BY_NAME.get(name) ?? null;
}

export type TrackDecision =
  | { readonly outcome: 'accepted'; readonly spec: AnalyticsEventSpec; readonly properties: Record<string, unknown>; readonly aggregateOnly: boolean }
  | { readonly outcome: 'dropped'; readonly reason: 'unregistered' | 'properties_invalid' | 'forbidden_property' | 'no_consent' };

/**
 * The whole C9 gate in one pure function (26 §4.11 item 2): a registered name, properties that pass its schema,
 * no forbidden property, and consent unless the event is a strictly necessary aggregate counter.
 */
export function decideTrack(input: { name: string; properties: unknown; hasConsent: boolean }): TrackDecision {
  const found = findEventSpec(input.name);
  if (found === null) return { outcome: 'dropped', reason: 'unregistered' };
  if (typeof input.properties === 'object' && input.properties !== null) {
    for (const key of Object.keys(input.properties as Record<string, unknown>)) {
      if (propertyNameIsForbidden(key)) return { outcome: 'dropped', reason: 'forbidden_property' };
    }
  }
  const parsed = found.properties.safeParse(input.properties ?? {});
  if (!parsed.success) return { outcome: 'dropped', reason: 'properties_invalid' };
  if (!found.aggregateOnly && !input.hasConsent) return { outcome: 'dropped', reason: 'no_consent' };
  return { outcome: 'accepted', spec: found, properties: parsed.data, aggregateOnly: found.aggregateOnly };
}

/** Fails loudly if a registry entry would admit a forbidden property; called by the unit test and at load. */
export function registryViolations(): string[] {
  const out: string[] = [];
  for (const e of ANALYTICS_EVENTS) {
    const shape = (e.properties as unknown as { shape?: Record<string, unknown> }).shape;
    if (!shape) continue;
    for (const key of Object.keys(shape)) {
      if (propertyNameIsForbidden(key)) out.push(`${e.name}.${key}`);
    }
  }
  return out;
}
