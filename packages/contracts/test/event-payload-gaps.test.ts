/**
 * The payload fields consumers were missing (reported by the 17 Pay build). Each is now in the producing module's
 * §5.3 table and therefore in the generated descriptor, which `ctx.emit` validates — so an emitter that forgets a
 * required field fails at emit time instead of leaving the consumer to guess.
 */
import { describe, expect, test } from 'vitest';
import { StaffingPlacementEndingNoticeAmended, StaffingPlacementEndingNoticeIssued } from '../src/staffing/events';
import { WorkBriefSubmitted, WorkWorkSessionClosed } from '../src/work/events';
import { PayDisputeOpened } from '../src/pay/events';
import { StandingAccountReviewDecided, StandingAppealDecided, StandingChainVerificationFailed } from '../src/standing/events';
import { VettingQualificationResultIssued } from '../src/vetting/events';
import { ContentCopyGateChanged } from '../src/content/events';
import { PlatformSlaClockBreached } from '../src/platform/events';
import { IamAccountDeletionCompleted, IamAccountDeletionScheduled, IamApiKeyCreated } from '../src/iam/events';
import { OpsProtectedSteppedAway } from '../src/ops/events';

const uuid = () => crypto.randomUUID();

describe('work pays from pay_subject (17 §5.4)', () => {
  const session = {
    work_session_id: uuid(), subject_type: 'brief', subject_id: uuid(), engagement_id: uuid(), lab_org_id: uuid(),
    focused_seconds: 600, credited_seconds: 0, is_rework: false, closed_at: new Date().toISOString(), placement_id: uuid(),
    protected_category: null, close_reason: 'submitted', paused_seconds: 0, held_seconds: 0, cap_seconds: 7200,
  };

  test('work.work_session.closed carries pay_subject, and null is a valid answer for unpriced work', () => {
    expect(WorkWorkSessionClosed.payload.safeParse({ ...session, pay_subject: 'pairwise' }).success).toBe(true);
    expect(WorkWorkSessionClosed.payload.safeParse({ ...session, pay_subject: null }).success).toBe(true);
    expect(Object.keys(WorkWorkSessionClosed.payload.shape)).toContain('pay_subject');
  });

  /**
   * A session is opened for a brief, a review (`work.OpenReviewSession`) or a training module, and only the brief
   * carries a placement, an overrun cap and an estimate: `modules/work/src/commands/sessions.ts` opens the other
   * two with `placementId`, `capSeconds`, `estimateMinSeconds` and `estimateMaxSeconds` all null, and a review
   * session's `engagementId` is null unless the caller passes one. All four were declared non-nullable, so
   * `emitSessionClosed` could not emit for either kind: `ctx.emit` returned WORK.EVENT_PAYLOAD_INVALID, and
   * `closeSession` returns that error, so the whole close failed and rolled back. 17 accrues review time from this
   * event (`35` R-038), so that path could never have run. These two cases pin it.
   */
  const nonBrief = { ...session, placement_id: null, cap_seconds: null, estimate_min_seconds: null, estimate_max_seconds: null };

  test('a review session closes: no placement, no cap, no estimate, and no engagement', () => {
    const review = { ...nonBrief, subject_type: 'review', review_kind: 'calibration', engagement_id: null, pay_subject: 'review' };
    const r = WorkWorkSessionClosed.payload.safeParse(review);
    expect(r.success, r.success ? '' : JSON.stringify(r.error.issues.map((i) => `${i.path.join('.')}:${i.code}`))).toBe(true);
  });

  test('a training session closes: a placement but no cap and no estimate', () => {
    const training = { ...nonBrief, subject_type: 'training_module', placement_id: uuid(), close_reason: 'completed', pay_subject: null };
    const r = WorkWorkSessionClosed.payload.safeParse(training);
    expect(r.success, r.success ? '' : JSON.stringify(r.error.issues.map((i) => `${i.path.join('.')}:${i.code}`))).toBe(true);
  });

  test('a brief session still carries all four, and the estimate stays an integer when present', () => {
    const brief = { ...session, estimate_min_seconds: 600, estimate_max_seconds: 1800, purpose: 'production', rate: { amount_minor: '1200', currency: 'USD', unit: 'hour' }, pay_subject: 'pairwise' };
    expect(WorkWorkSessionClosed.payload.safeParse(brief).success).toBe(true);
    expect(WorkWorkSessionClosed.payload.safeParse({ ...brief, estimate_min_seconds: 'ten minutes' }).success).toBe(false);
  });

  test('work.brief.submitted carries pay_subject', () => {
    expect(Object.keys(WorkBriefSubmitted.payload.shape)).toContain('pay_subject');
    expect(
      WorkBriefSubmitted.payload.safeParse({
        brief_id: uuid(), submission_id: uuid(), revision_no: 1, item_id: uuid(), engagement_id: uuid(),
        brief_type_code: 'pairwise', purpose: 'production', pay_subject: 'pairwise', standard_version_id: uuid(),
        submitted_at: new Date().toISOString(), client_submitted_at: new Date().toISOString(), is_offline_queued: false, is_late_offline: false,
      }).success,
    ).toBe(true);
  });
});

describe('staffing dates wind-down pay from notice_on (C2)', () => {
  const issued = {
    ending_notice_id: uuid(), placement_id: uuid(), kind: 'early_end', reason_code: 'ENG-END/scope_change',
    end_on: '2026-11-01', notice_days_required: 14, notice_days_given: 14, shortfall_days: 0,
    wind_down: { amount_minor: '0', currency: 'GBP' }, wind_down_calc_sha256: 'a'.repeat(64), decision_record_id: uuid(),
  };

  test('ending_notice_issued requires notice_on: an emitter cannot omit it and leave 17 to assume today', () => {
    expect(StaffingPlacementEndingNoticeIssued.payload.safeParse(issued).success).toBe(false);
    expect(StaffingPlacementEndingNoticeIssued.payload.safeParse({ ...issued, notice_on: '2026-10-18' }).success).toBe(true);
  });

  test('ending_notice_amended requires notice_on, which an amendment never changes', () => {
    const amended = {
      ending_notice_id: uuid(), placement_id: uuid(), old_end_on: '2026-11-01', new_end_on: '2026-11-15',
      old_wind_down: { amount_minor: '0', currency: 'GBP' }, new_wind_down: { amount_minor: '0', currency: 'GBP' },
      practitioner_agreement_dr_id: null,
    };
    expect(StaffingPlacementEndingNoticeAmended.payload.safeParse(amended).success).toBe(false);
    expect(StaffingPlacementEndingNoticeAmended.payload.safeParse({ ...amended, notice_on: '2026-10-18' }).success).toBe(true);
  });
});

describe('ids that are genuinely absent are nullable, not a nil UUID', () => {
  test('pay.dispute.opened.decide_by_on is null until the C5 SLA parameter is seeded', () => {
    const base = { pay_dispute_id: 'pqy_01JA00000000000000000000AB', ref: 'PQ-ABC123', category: 'rate_wrong' };
    expect(PayDisputeOpened.payload.safeParse({ ...base, decide_by_on: null }).success).toBe(true);
    expect(PayDisputeOpened.payload.safeParse({ ...base, decide_by_on: '2026-11-01' }).success).toBe(true);
  });

  test('standing may say "no appeal", "no revision" and "no fraud finding" without inventing a uuid', () => {
    expect(
      StandingAccountReviewDecided.payload.safeParse({ account_review_id: uuid(), outcome: 'withdrawn', appeal_id: null, dr_id: uuid(), revises_dr_id: null }).success,
    ).toBe(true);
    expect(
      StandingAppealDecided.payload.safeParse({
        appeal_id: uuid(), subject: { type: 'account_review', id: uuid() }, outcome: 'upheld', grounds: ['process'],
        dr_id: uuid(), original_dr_id: uuid(), fraud_finding_dr_id: null, remedies: [],
      }).success,
    ).toBe(true);
    expect(StandingChainVerificationFailed.payload.safeParse({ chain_day: '2026-10-09', result: 'row_hash_mismatch', first_bad_dr_id: null }).success).toBe(true);
  });

  test('a closure with no practitioner record says null, not the person own user id (10 §5.3)', () => {
    // Before 60621ab the field was required, so the command put the closing person's own `usr_` id in a
    // practitioner-keyed slot and no eraser could ever match it. Every consumer must now survive the null:
    // 11, 19 and 25 guard it in their handlers.
    const completed = { closure_id: uuid(), user_id: uuid() };
    expect(IamAccountDeletionCompleted.payload.safeParse({ ...completed, practitioner_id: null }).success).toBe(true);
    expect(IamAccountDeletionCompleted.payload.safeParse({ ...completed, practitioner_id: uuid() }).success).toBe(true);
    const scheduled = { ...completed, blocked: false, cooling_off_ends_at: new Date().toISOString() };
    expect(IamAccountDeletionScheduled.payload.safeParse({ ...scheduled, practitioner_id: null }).success).toBe(true);
  });

  test('iam.api_key.created.rotated_from_id is null for a key that was created rather than rotated', () => {
    const base = { lab_org_id: uuid(), api_key_id: uuid(), scopes: ['read'], expires_at: new Date().toISOString() };
    expect(IamApiKeyCreated.payload.safeParse({ ...base, rotated_from_id: null }).success).toBe(true);
    expect(IamApiKeyCreated.payload.safeParse({ ...base, rotated_from_id: uuid() }).success).toBe(true);
  });

  test('a vetting result with no application and no predecessor parses', () => {
    expect(
      VettingQualificationResultIssued.payload.safeParse({
        qualification_result_id: uuid(), application_id: null, practitioner_id: uuid(), qualification_id: uuid(),
        outcome: 'qualified', band_code: 'B', supersedes_result_id: null,
      }).success,
    ).toBe(true);
  });
});

describe('`_id` names that are not entity ids (generator exception, 00 §6)', () => {
  test('content.copy_gate.changed.commitment_id is a C-code, so a gate change is not rejected as a bad id', () => {
    const base = { gate_key: 'open_ledger_live', variant: 'live' };
    expect(ContentCopyGateChanged.payload.safeParse({ ...base, commitment_id: 'C19' }).success).toBe(true);
    expect(ContentCopyGateChanged.payload.safeParse({ ...base, commitment_id: 'C22' }).success).toBe(true);
    // The old `<name>_id` typing accepted a uuid and rejected every real value — the opposite of the truth.
    expect(ContentCopyGateChanged.payload.safeParse({ ...base, commitment_id: uuid() }).success).toBe(false);
    expect(ContentCopyGateChanged.payload.safeParse({ ...base, commitment_id: 'C23' }).success).toBe(false);
  });

  test('ops.protected.stepped_away.source_page_id is a page ID, which is what the command accepts', () => {
    // The producer input is a `z.enum` of page IDs (`E-56`, `E-04`, `M-05`, `W-08`, `W-01`), none of which the
    // `<name>_id` entity-id typing accepted — so v1 as snapshotted described a shape never emitted.
    const base = { practitioner_id: uuid() };
    expect(OpsProtectedSteppedAway.payload.safeParse({ ...base, source_page_id: 'E-56' }).success).toBe(true);
    expect(OpsProtectedSteppedAway.payload.safeParse({ ...base, source_page_id: 'W-08' }).success).toBe(true);
    expect(OpsProtectedSteppedAway.payload.safeParse({ ...base, source_page_id: uuid() }).success).toBe(false);
  });

  test('platform.sla_clock.breached.commitment_ids are C-codes too (ck_sla_definitions__commitment_ids)', () => {
    // The subject is the pair `subject_type` / `subject_id`, which is what `platform._emit_clock_event` builds
    // for all seven clock events. This read `subject: { type, id }`, the nested object 26 §5.3's payload cell
    // named in prose and the generator turned into a required field nobody ever emitted — so this fixture
    // described a payload that has never existed, and the parse it asserts could not have run in production.
    const base = { clock_id: uuid(), clock_code: 'SLA-APPEAL', subject_type: 'appeal', subject_id: uuid(), due_at: new Date().toISOString(), breached_at: new Date().toISOString() };
    expect(PlatformSlaClockBreached.payload.safeParse({ ...base, commitment_ids: ['C6'] }).success).toBe(true);
    expect(PlatformSlaClockBreached.payload.safeParse({ ...base, commitment_ids: [] }).success).toBe(true);
    expect(PlatformSlaClockBreached.payload.safeParse({ ...base, commitment_ids: [uuid()] }).success).toBe(false);
  });
});
