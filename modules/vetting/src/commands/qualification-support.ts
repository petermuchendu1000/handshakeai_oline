/** Helpers shared by the qualification commands (12 §3.3, §3.5, §4.3). */
import type { CommandContext } from '@pantheons/kernel';
import { listApplicationsOf } from '../infra/applications-repo';
import { applyChecklist } from './checklist';
import { inSavepoint } from './support';

/**
 * Refreshes the open checklists of a practitioner after an attempt or result changed (12 §3.2 step events), each in
 * a savepoint: a checklist that cannot be refreshed now (an owner unavailable, C1 parameter missing) is corrected by
 * the nightly refresh, and never blocks the qualification command itself.
 */
export async function refreshOpenChecklists(ctx: CommandContext, practitionerId: string): Promise<void> {
  const apps = await listApplicationsOf(ctx.tx, practitionerId, true);
  for (const app of apps) {
    if (app.status === 'information_requested') continue;
    await inSavepoint(ctx, () => applyChecklist(ctx, app));
  }
}
