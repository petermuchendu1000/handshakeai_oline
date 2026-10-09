/** Access to a Standard's project for authoring roles (13 §6.1: lab `standards:write`, staff `standards:write`). */
import type { CommandContext, Result } from '@pantheons/kernel';
import { requireAccess } from './_shared';

export function standardsWriteAccess(ctx: Pick<CommandContext, 'tx' | 'actor'>, labOrgId: string, projectId: string): Promise<Result<'lab' | 'staff' | 'system'>> {
  return requireAccess(ctx, { lab: 'standards:write', staff: 'standards:write' }, labOrgId, projectId);
}
