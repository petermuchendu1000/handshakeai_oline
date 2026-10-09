/** Expertise taxonomy versions (11 §3.7; D-46): publication guards. */
export interface TaxonomyChange {
  readonly kind: 'add_field' | 'rename_field' | 'retire_field' | 'add_credential_type' | 'retire_credential_type';
  readonly slug: string;
}

export type PublishCheck = 'ok' | 'slug_conflict' | 'approver_required' | 'same_approver';

/** Slugs unique within the change set and against existing rows; retirements need an approver who is not the publisher. */
export function checkPublish(changes: readonly TaxonomyChange[], existingSlugs: ReadonlySet<string>, publisherId: string, approverId: string | null): PublishCheck {
  const added = changes.filter((c) => c.kind === 'add_field' || c.kind === 'add_credential_type').map((c) => c.slug);
  if (new Set(added).size !== added.length || added.some((s) => existingSlugs.has(s))) return 'slug_conflict';
  const retires = changes.some((c) => c.kind === 'retire_field' || c.kind === 'retire_credential_type');
  if (retires && approverId === null) return 'approver_required';
  if (retires && approverId === publisherId) return 'same_approver';
  return 'ok';
}

export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
