/**
 * FlagRulesV1 evaluation (26 §2.2 `rules`, §4.8 item 4, ADR-0029): server-side, deterministic per subject.
 * Pure: the subject hash is passed in so tests can pin it.
 *
 * Rules: `default` (bool or variant); `environments` overrides of `default`; `actor_kinds`, `lab_org_ids` and
 * `user_ids` allow-lists that switch the flag on for matching subjects; `rollout_bps` turns it on for
 * `hash mod 10000 < rollout_bps`. Unknown or malformed rules fail closed to the declared default.
 */
import { z } from 'zod';

export const flagRulesV1Schema = z.object({
  default: z.union([z.boolean(), z.string()]),
  environments: z.record(z.string(), z.union([z.boolean(), z.string()])).optional(),
  actor_kinds: z.array(z.string()).optional(),
  lab_org_ids: z.array(z.string()).optional(),
  user_ids: z.array(z.string()).optional(),
  rollout_bps: z.number().int().min(0).max(10_000).optional(),
});
export type FlagRulesV1 = z.infer<typeof flagRulesV1Schema>;

export interface FlagSubject {
  readonly environment: string;
  readonly actorKind: string;
  readonly userId: string | null;
  readonly labOrgId: string | null;
  /** `hash(flag_key, user_id or lab_org_id) mod 10000`, or null for anonymous subjects. */
  readonly bucket: number | null;
}

export function evaluateFlagRules(rawRules: unknown, subject: FlagSubject, declaredDefault: boolean | string): boolean | string {
  const parsed = flagRulesV1Schema.safeParse(rawRules);
  if (!parsed.success) return declaredDefault;
  const rules = parsed.data;
  const base = rules.environments?.[subject.environment] ?? rules.default;
  if (typeof base === 'string') return base;
  if (base) return true;
  if (rules.actor_kinds?.includes(subject.actorKind)) return true;
  if (subject.userId !== null && rules.user_ids?.includes(subject.userId)) return true;
  if (subject.labOrgId !== null && rules.lab_org_ids?.includes(subject.labOrgId)) return true;
  if (rules.rollout_bps !== undefined && subject.bucket !== null && subject.bucket < rules.rollout_bps) return true;
  return false;
}
