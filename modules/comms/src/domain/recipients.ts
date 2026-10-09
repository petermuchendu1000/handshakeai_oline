/**
 * `recipient_rule` (22 §2.2, §4.1 step 2): parsed into a typed rule. Pure.
 */
export type RecipientRule =
  | { readonly kind: 'subject_practitioner' }
  | { readonly kind: 'tenant_role'; readonly roles: readonly string[] }
  | { readonly kind: 'staff_role'; readonly roles: readonly string[]; readonly scope: 'tenant' | 'project' | 'field' | null }
  | { readonly kind: 'contact_point_verified' }
  | { readonly kind: 'requester' }
  | { readonly kind: 'event_user'; readonly field: string }
  | { readonly kind: 'recipient_query'; readonly queryKey: string }
  | { readonly kind: 'topic'; readonly topic: string };

export function parseRecipientRule(rule: string): RecipientRule | null {
  if (rule === 'subject_practitioner') return { kind: 'subject_practitioner' };
  if (rule === 'contact_point:verified') return { kind: 'contact_point_verified' };
  if (rule === 'requester') return { kind: 'requester' };
  let m = /^tenant_role:(lab_[a-z_]+(?:,lab_[a-z_]+)*)$/.exec(rule);
  if (m) return { kind: 'tenant_role', roles: (m[1] as string).split(',') };
  m = /^staff_role:([a-z_]+(?:,[a-z_]+)*)(?:@(tenant|project|field))?$/.exec(rule);
  if (m) return { kind: 'staff_role', roles: (m[1] as string).split(','), scope: (m[2] as 'tenant' | 'project' | 'field' | undefined) ?? null };
  m = /^event_user:([a-z_]+)$/.exec(rule);
  if (m) return { kind: 'event_user', field: m[1] as string };
  m = /^recipient_query:([a-z]+\.[A-Z][A-Za-z]+)$/.exec(rule);
  if (m) return { kind: 'recipient_query', queryKey: m[1] as string };
  m = /^topic:([a-z_]+)$/.exec(rule);
  if (m) return { kind: 'topic', topic: m[1] as string };
  return null;
}

/** User IDs in a payload field, single or array (`event_user:<field>`). */
export function idsInField(payload: Readonly<Record<string, unknown>>, field: string): string[] {
  const v = payload[field];
  if (typeof v === 'string') return [v];
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string');
  return [];
}
