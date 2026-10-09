/**
 * Access helpers for module 13's queries (13 §5.2, §6). RLS is the backstop (a row the actor cannot see reads as
 * missing → NOT_FOUND, never a cross-tenant 403); the explicit permission check gives a lab member of the right
 * tenant without the permission a clear FORBIDDEN. Not a query file.
 */
import { ok, type ActorContext, type QueryContext, type Result } from '@pantheons/kernel';
import { labsFail } from '../domain/errors';
import { getProject, type ProjectRow } from '../infra/projects-repo';
import { requireAccess } from '../commands/_shared';

export type Audience = 'lab' | 'staff' | 'system' | 'practitioner';

export interface ProjectAccess {
  readonly project: ProjectRow;
  readonly audience: 'lab' | 'staff' | 'system';
}

/** A project the actor can read with one of the given permissions. */
export async function projectFor(
  ctx: QueryContext,
  projectId: string,
  perms: { lab?: string | readonly string[]; staff?: string | readonly string[]; system?: boolean },
): Promise<Result<ProjectAccess>> {
  const project = await getProject(ctx.tx, projectId);
  if (!project) return labsFail('NOT_FOUND');
  const access = await requireAccess(ctx, perms, project.labOrgId, project.id);
  if (!access.ok) return access;
  return ok({ project, audience: access.value });
}

/** A tenant object (already loaded through RLS) the actor can read. */
export async function tenantAccess(
  ctx: QueryContext,
  labOrgId: string,
  projectId: string | null,
  perms: { lab?: string | readonly string[]; staff?: string | readonly string[]; system?: boolean; practitioner?: boolean },
): Promise<Result<Audience>> {
  if (ctx.actor.kind === 'practitioner') return perms.practitioner === true ? ok('practitioner') : labsFail('NOT_FOUND');
  return requireAccess(ctx, perms, labOrgId, projectId);
}

/** The London civil date of an instant (the contracting calendar's zone, 13 §4.13). */
export function civilDateIn(instant: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(instant));
  const get = (t: string): string => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export const isLab = (a: ActorContext): boolean => a.kind === 'lab_member';
export const big = (v: bigint | null | undefined): string | null => (v === null || v === undefined ? null : v.toString());
