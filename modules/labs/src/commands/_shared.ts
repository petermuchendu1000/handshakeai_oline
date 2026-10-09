/**
 * Shared pieces of module 13's commands: actor-level authorisation, row-level permission checks through the
 * database helpers (`app.has_lab_permission`, `app.staff_can`, 00 §5.3, 35 R-086), parameter reads (00 §12.3) and
 * typed IDs for event payloads (00 §3.2). Permission codes are the seeded ones (iam seed 20261008420000 maps
 * `projects:pause` → `project_pauses:write`, `sow:comment` → `sow_comments:write`, `sow:sign` → `sow:approve`,
 * `standards:publish` → `standard_releases:write` / `standard_releases:approve`).
 */
import { formatTypedId, ok, type ActorContext, type CommandContext, type DbTransaction, type QueryContext, type Result, type StaffRole, type TypedIdPrefix } from '@pantheons/kernel';
import { labsFail } from '../domain/errors';
import { sqlOf } from '../infra/sql';

export const isLabMember = (a: ActorContext): boolean => a.kind === 'lab_member' && a.userId !== null && a.labOrgId !== undefined;
export const isStaff = (a: ActorContext): boolean => a.kind === 'staff' && a.userId !== null;
export const isStaffWith = (a: ActorContext, roles: readonly StaffRole[]): boolean => a.kind === 'staff' && (a.staffRoles ?? []).some((r) => roles.includes(r as StaffRole));
export const isLabOrStaff = (a: ActorContext): boolean => isLabMember(a) || isStaff(a);
export const isSystemActor = (a: ActorContext, job?: string): boolean => a.kind === 'system' && (job === undefined || a.job === job);
export const isPractitioner = (a: ActorContext): boolean => a.kind === 'practitioner' && a.practitionerId !== undefined;

/** `actor_kind` columns of labs tables. */
export function actorKindOf(a: ActorContext): 'lab_member' | 'staff' | 'system' {
  if (a.kind === 'lab_member') return 'lab_member';
  if (a.kind === 'staff') return 'staff';
  return 'system';
}

export async function labCan(tx: DbTransaction, labOrgId: string, permission: string, projectId: string | null = null): Promise<boolean> {
  const rows = await sqlOf(tx)<{ ok: boolean }[]>`select app.has_lab_permission(${labOrgId}, ${permission}, ${projectId}) as ok`;
  return rows[0]?.ok === true;
}

export async function staffCan(tx: DbTransaction, permission: string, labOrgId: string | null = null): Promise<boolean> {
  const rows = await sqlOf(tx)<{ ok: boolean }[]>`select app.staff_can(${permission}, ${labOrgId}) as ok`;
  return rows[0]?.ok === true;
}

/**
 * Row-level access for a command or query: lab members need `lab` in the tenant (and project), staff need `staff`
 * within the grant's client scope. System actors pass. A miss on a tenant object answers NOT_FOUND (cross-tenant
 * objects are 404, 13 §5.1); a lab member of the right tenant without the permission gets FORBIDDEN.
 */
export async function requireAccess(
  ctx: Pick<CommandContext, 'tx' | 'actor'> | Pick<QueryContext, 'tx' | 'actor'>,
  perms: { lab?: string | readonly string[]; staff?: string | readonly string[]; system?: boolean },
  labOrgId: string,
  projectId: string | null = null,
): Promise<Result<'lab' | 'staff' | 'system'>> {
  const a = ctx.actor;
  const list = (p: string | readonly string[] | undefined): readonly string[] => (p === undefined ? [] : typeof p === 'string' ? [p] : p);
  if (a.kind === 'system') return perms.system === false ? labsFail('FORBIDDEN') : ok('system');
  if (a.kind === 'lab_member') {
    if (a.labOrgId !== labOrgId) return labsFail('NOT_FOUND');
    for (const p of list(perms.lab)) if (await labCan(ctx.tx, labOrgId, p, projectId)) return ok('lab');
    return labsFail('FORBIDDEN');
  }
  if (a.kind === 'staff') {
    for (const p of list(perms.staff)) if (await staffCan(ctx.tx, p, labOrgId)) return ok('staff');
    return labsFail('FORBIDDEN');
  }
  return labsFail('NOT_FOUND');
}

/** A numeric parameter at the command's instant (fails closed when missing, 00 §12.3). */
export async function numberParam(ctx: Pick<CommandContext, 'getParameter' | 'now'>, key: string): Promise<Result<{ value: number; versionRef: string }>> {
  const r = await ctx.getParameter<unknown>(key, ctx.now);
  if (!r.ok) return r;
  const v = r.value.value;
  if (typeof v !== 'number' || !Number.isFinite(v)) return labsFail('DEPENDENCY_UNAVAILABLE', { parameter: key, reason: 'not_a_number' });
  return ok({ value: v, versionRef: `${key}@v${r.value.versionNo}` });
}

/** A parameter that may legitimately be null (e.g. `labs.closed_listing_redirect_days`, D-70). */
export async function nullableNumberParam(ctx: Pick<CommandContext, 'getParameter' | 'now'>, key: string): Promise<Result<number | null>> {
  const r = await ctx.getParameter<unknown>(key, ctx.now);
  if (!r.ok) return r;
  const v = r.value.value;
  if (v === null) return ok(null);
  if (typeof v !== 'number' || !Number.isFinite(v)) return labsFail('DEPENDENCY_UNAVAILABLE', { parameter: key, reason: 'not_a_number' });
  return ok(v);
}

/** Typed ID for event payloads (`eng_…`, `prj_…`). */
export const tid = (prefix: TypedIdPrefix, uuid: string): string => formatTypedId(prefix, uuid);

/** Money in event payloads (00 §7.1: decimal string minor units). */
export const moneyJson = (amountMinor: bigint, currency: string): { amount_minor: string; currency: string } => ({ amount_minor: amountMinor.toString(), currency });

/** The role label shown on notices ("Delivery lead", role not name, E-25). */
export function authorRoleLabel(a: ActorContext): string {
  if (a.kind === 'lab_member') return 'Client team';
  if (a.kind === 'staff') {
    const roles = a.staffRoles ?? [];
    if (roles.includes('delivery_lead')) return 'Delivery lead';
    if (roles.includes('finance_approver')) return 'Finance';
    if (roles.includes('qa_lead')) return 'QA lead';
    return 'Pantheons team';
  }
  return 'Pantheons';
}

/** The user id of an actor known to be a person (commands that require one authorise it first). */
export const userOf = (a: ActorContext): string => a.userId as string;

export const uuidSchemaMessage = 'Expected a UUID';
