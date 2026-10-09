/**
 * Creating an engagement notice inside another command's transaction (13 §3.15 "internal from release, rate raise,
 * pause"): insert, then `labs.engagement_notice.issued` (22 fans out to placements, S-26). The notice's DR is the
 * calling command's.
 */
import { LabsEngagementNoticeIssued, LabsEngagementNoticeWithdrawn } from '@pantheons/contracts/labs';
import { civilDateIn, ok, type CommandContext, type DbTransaction, type Instant, type Result } from '@pantheons/kernel';
import type { NoticeType } from '../domain/enums';
import { noticeGivenDays } from '../domain/notices';
import { insertNotice, withdrawNotice } from '../infra/engagements-repo';
import { authorRoleLabel, tid } from './_shared';

export interface InternalNotice {
  readonly labOrgId: string;
  readonly engagementId: string;
  readonly timeZone: string;
  readonly noticeType: NoticeType;
  readonly title: string;
  readonly whatChanges: string;
  readonly why: string;
  readonly options: readonly string[];
  readonly effectiveAt: Instant;
  readonly requiresAcknowledgement: boolean;
  readonly standardReleaseId?: string | null;
  readonly previousRateMinor?: bigint | null;
  readonly newRateMinor?: bigint | null;
  readonly previousEndOn?: string | null;
  readonly newEndOn?: string | null;
  readonly decisionRecordId: string | null;
  readonly recipientCount: number;
}

export async function issueInternalNotice(ctx: CommandContext, w: DbTransaction, n: InternalNotice): Promise<Result<{ noticeId: string }>> {
  const given = noticeGivenDays(civilDateIn(ctx.now, n.timeZone), civilDateIn(n.effectiveAt, n.timeZone));
  const noticeId = await insertNotice(w, {
    labOrgId: n.labOrgId, engagementId: n.engagementId, noticeType: n.noticeType, title: n.title, whatChanges: n.whatChanges, why: n.why, options: n.options,
    effectiveAt: n.effectiveAt, noticeGivenDays: given, requiresAcknowledgement: n.requiresAcknowledgement, standardReleaseId: n.standardReleaseId ?? null,
    previousRateMinor: n.previousRateMinor ?? null, newRateMinor: n.newRateMinor ?? null, previousEndOn: n.previousEndOn ?? null, newEndOn: n.newEndOn ?? null,
    authorRoleLabel: authorRoleLabel(ctx.actor), decisionRecordId: n.decisionRecordId, recipientCount: n.recipientCount,
    issuedBy: ctx.actor.userId as string,
  });
  const emitted = await ctx.emit(
    LabsEngagementNoticeIssued,
    { engagement_notice_id: tid('ntc', noticeId), engagement_id: tid('eng', n.engagementId), notice_type: n.noticeType, effective_at: n.effectiveAt, requires_acknowledgement: n.requiresAcknowledgement },
    { aggregateId: noticeId, tenantId: n.labOrgId, decisionRecordId: n.decisionRecordId },
  );
  if (!emitted.ok) return emitted;
  return ok({ noticeId });
}

export async function withdrawInternalNotice(ctx: CommandContext, w: DbTransaction, n: { noticeId: string; engagementId: string; labOrgId: string; reason: string; decisionRecordId: string | null }): Promise<Result<boolean>> {
  const withdrawn = await withdrawNotice(w, n.noticeId, n.reason);
  if (!withdrawn) return ok(false);
  const emitted = await ctx.emit(LabsEngagementNoticeWithdrawn, { engagement_notice_id: tid('ntc', n.noticeId), engagement_id: tid('eng', n.engagementId) }, { aggregateId: n.noticeId, tenantId: n.labOrgId, decisionRecordId: n.decisionRecordId });
  if (!emitted.ok) return emitted;
  return ok(true);
}
