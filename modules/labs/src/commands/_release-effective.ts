/**
 * A release becoming effective (13 §3.9, §3.10, §4.6 item 7): version `live`, the previous live version
 * `superseded`, `standards.live_version_id`, release `effective`, `SLA-RULE-GRACE` stopped (met), event. 15 pins new
 * briefs from here; earlier pins keep their version until `grace_ends_at` (X2).
 */
import { LabsStandardReleaseEffective } from '@pantheons/contracts/labs';
import { ok, type CommandContext, type DbTransaction, type Result } from '@pantheons/kernel';
import { stopClock } from '../infra/clocks';
import { getRelease, listVersions, makeVersionLive, markReleaseEffective, setLiveVersion, supersedeVersion } from '../infra/standards-repo';
import { guarded } from '../infra/sql';
import { tid } from './_shared';

export async function makeEffectiveInTx(ctx: CommandContext, w: DbTransaction, releaseId: string): Promise<Result<boolean>> {
  const release = await getRelease(w, releaseId);
  if (!release || release.status !== 'published') return ok(false);
  const r = await guarded(w, async () => {
    const live = (await listVersions(w, release.standardId)).find((v) => v.status === 'live' && v.id !== release.standardVersionId) ?? null;
    if (live) await supersedeVersion(w, live.id, release.standardVersionId);
    if (!(await makeVersionLive(w, release.standardVersionId))) return { done: false, superseded: null };
    await setLiveVersion(w, release.standardId, release.standardVersionId);
    if (!(await markReleaseEffective(w, release.id))) throw new Error('LABS.RELEASE_TRANSITION_INVALID: release not yet due');
    return { done: true, superseded: live?.id ?? null };
  });
  if (!r.ok) return r;
  if (!r.value.done) return ok(false);
  if (release.slaClockId) {
    const stopped = await stopClock(w, release.slaClockId, 'effective', { kind: ctx.actor.kind, id: ctx.actor.userId, correlationId: ctx.actor.correlationId });
    if (!stopped.ok) return stopped;
  }
  const emitted = await ctx.emit(
    LabsStandardReleaseEffective,
    {
      standard_release_id: tid('rel', release.id), standard_version_id: tid('std', release.standardVersionId), superseded_version_id: r.value.superseded ? tid('std', r.value.superseded) : null,
      grace_ends_at: release.graceEndsAt, engagement_ids: release.affectedEngagementIds.map((e) => tid('eng', e)),
    },
    { aggregateId: release.id, tenantId: release.labOrgId, decisionRecordId: release.decisionRecordId },
  );
  if (!emitted.ok) return emitted;
  return ok(true);
}
