/**
 * `e2e.handoff_*` — the hand-off contract suite of `32` §12.3 and `33` §7.9.
 *
 * `32` §12.3: "every hand-off row in §3.12, §4.11 and §11 becomes `e2e.handoff_<nn>`, asserting that the consumer
 * is registered and that the payload carries the fields it reads." `32` §11's header says the same and adds the
 * mapping `HO-01` → `e2e.handoff_01` (per `35` R-146, and `32` §12.2 Q-32-1: "one test per row … run in CI against
 * `subscribers.ts` registrations"). `33` §7.9 places the suite in `apps/web/test/journeys/` because the
 * composition root is the only package allowed to load every module.
 *
 * It lives below the browser: it loads `src/server/composition.ts` and reads `subscriptions`, the array the
 * outbox relay dispatches through (`26` §4.1). No database, no network, no clock, no environment variables — the
 * `CommandEnvironment` handed to each handler throws on first property access, so nothing can reach I/O.
 *
 * ---------------------------------------------------------------------------------------------------------------
 * TWO THINGS THE DOCUMENTS DO NOT SETTLE, recorded here rather than invented (OWED to `32`/`33`):
 *
 * 1. **The `e2e.handoff_<nn>` numbering collides.** §3.12 has rows 1–24, §4.11 rows 1–18 and §11 HO-01–HO-20, and
 *    §12.3 maps all three onto one `e2e.handoff_<nn>` space. §11 fixes `HO-01` → `e2e.handoff_01`, so the HO rows
 *    keep the bare numbers and the two journey checklists are prefixed: `e2e.handoff_j1_01`…`j1_24` for §3.12 and
 *    `e2e.handoff_j2_01`…`j2_18` for §4.11. Both spellings satisfy `33` §7.2's canonical form
 *    (`e2e(\.[a-z0-9_]+)+`, see `tooling/release/src/enforcement.ts` `TEST_ID`).
 * 2. **The global payload test has no document-given ID.** §12.3 names IDs only for the 62 documented rows, and
 *    the registry holds 529 subscriptions. The global test below is `e2e.handoff_payload_contract_*`.
 *
 * Neither ID needs registering in `ops.enforcement_controls`: `main.yml`'s `report` job passes `--known` to
 * `pnpm release:enforcement` (`.github/workflows/main.yml`), and `splitByRegistered` in
 * `tooling/release/src/enforcement.ts` drops unregistered names before the file is written — exactly because
 * `ops.RecordEnforcementTests` fails the WHOLE batch on one unregistered name
 * (`modules/ops/src/commands/jobs.ts`, `OPS.UNKNOWN_TEST_NAME`). These IDs are journey test IDs, not commitment
 * controls: `33` §7.10 registers the module §1.3 / §10.1 rows, which these are not.
 *
 * ---------------------------------------------------------------------------------------------------------------
 * WHAT "THE CONSUMER IS REGISTERED" ASSERTS. §3.12 and §4.11 name consumers as a module number plus a handler or
 * command name ("12 `ConvertApplicationIntent`; 10 `onPractitionerCreated`"); the registry keys on the consumer
 * string (`vetting.on_practitioner_created`). Handler names are therefore recorded for the reader and the
 * assertion is on the module: at least one subscription whose `descriptor.type` is one of the row's events and
 * whose `consumer` starts with that module's schema name (the module-number → schema map is `32` §1.1 and `03`
 * §1). A row listing several producer events is satisfied per consumer by any one of them, which is the row's own
 * granularity.
 *
 * `subscribe()` already enforces `options.version === descriptor.version` and `maxAttempts` 1–10 at module load
 * (`packages/kernel/src/events.ts`), so neither is re-tested here.
 *
 * NOTHING IS SILENTLY SKIPPED. Every one of the 62 rows is a test. A row that cannot be asserted from the
 * registry (a synchronous call, a provider webhook, a resolution written as a disjunction) says so in its own
 * title, and `e2e.handoff_row_census` fails if the table does not hold exactly rows 1–24, 1–18 and 01–20.
 * A row the registry contradicts carries `gap`, which asserts the break is still exactly as recorded, so the test
 * turns red both when someone fixes it (update the table) and when someone breaks it further.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

// ---- Types the registry exposes ---------------------------------------------------------------------------------

interface Descriptor {
  readonly type: string;
  readonly version: number;
  readonly producer: string;
  readonly pii: string;
  readonly payload: z.ZodObject;
}
interface Sub {
  readonly consumer: string;
  readonly options: { readonly version: number };
  readonly descriptor: Descriptor;
  handle(ctx: unknown, event: unknown): Promise<{ ok: boolean; error?: { code?: string; details?: { issues?: unknown } } }>;
}

/**
 * What this suite covers goes to stdout, so the run itself shows it and not only this file. `process.stdout.write`
 * rather than `console.*`: `pantheons/no-console` (33 §8.2) reserves `console` for @pantheons/observability, and a
 * test harness has no logger.
 */
function report(line: string): void {
  process.stdout.write(`${line}\n`);
}

/** `32` §1.1 / `03` §1: the module code each hand-off row names, and the schema its consumer strings start with. */
const SCHEMA: Readonly<Record<number, string>> = {
  10: 'iam', 11: 'profile', 12: 'vetting', 13: 'labs', 14: 'staffing', 15: 'work', 16: 'quality', 17: 'pay',
  18: 'standing', 19: 'record', 20: 'ledger', 21: 'delivery', 22: 'comms', 23: 'content', 24: 'support',
  25: 'ops', 26: 'platform',
};

/** One documented consumer: the module number the row names, and the handler name it names (for the reader). */
interface Consumer {
  readonly module: number;
  readonly handler: string;
}
/** A documented consumer the registry contradicts: asserted absent, with why it matters and who owns the fix. */
interface Gap extends Consumer {
  readonly consequence: string;
  /** The event the gap is about, when it is not one of the row's own `events`. */
  readonly event?: string;
}
interface Row {
  /** The test ID suffix: `j1_07`, `j2_18`, `01`. */
  readonly id: string;
  /** The row's own "Producer event or call" cell. */
  readonly label: string;
  /** Producer event types the row names; empty when the row names a call or a webhook. */
  readonly events: readonly string[];
  /** Consumers asserted registered. */
  readonly consumers: readonly Consumer[];
  /** Consumers the registry contradicts: asserted ABSENT so the break stays visible. */
  readonly gaps?: readonly Gap[];
  /** Payload fields a resolution promises on an event, asserted declared in the descriptor. */
  readonly payload?: readonly { readonly event: string; readonly keys: readonly string[] }[];
  /** A row naming an event FAMILY (`profile.*`): assert the module subscribes to at least one event of it. */
  readonly family?: { readonly module: number; readonly producer: string };
  /** Why part or all of the row cannot be asserted from the registry. Goes in the title. */
  readonly notAssertable?: readonly string[];
}

// ---- §3.12 Hand-off checklist (journey 1): rows 1–24 ------------------------------------------------------------

const ROWS_J1: readonly Row[] = [
  { id: 'j1_01', label: 'iam.user.created', events: ['iam.user.created'], consumers: [{ module: 11, handler: 'CreatePractitioner' }] },
  { id: 'j1_02', label: 'profile.practitioner.created', events: ['profile.practitioner.created'], consumers: [{ module: 12, handler: 'ConvertApplicationIntent' }, { module: 10, handler: 'onPractitionerCreated' }] },
  {
    id: 'j1_03', label: 'profile.* verification events, iam.contact_point.verified',
    events: ['iam.contact_point.verified'], consumers: [{ module: 12, handler: 'RefreshApplicationChecklist' }],
    family: { module: 12, producer: 'profile' },
    notAssertable: ['"profile.* verification events" names a family, not an event type, so the family half is asserted only as "12 subscribes to at least one profile. event"; the concrete iam.contact_point.verified half is asserted exactly'],
  },
  { id: 'j1_04', label: 'profile.work_authorisation.declared', events: ['profile.work_authorisation.declared'], consumers: [{ module: 17, handler: 'EnsurePayee' }, { module: 14, handler: 'refreshFeatures' }] },
  { id: 'j1_05', label: 'vetting.qualification_attempt.started', events: ['vetting.qualification_attempt.started'], consumers: [{ module: 15, handler: 'IssueQualificationBriefs' }] },
  { id: 'j1_06', label: 'quality.review.approved (purpose qualification)', events: ['quality.review.approved'], consumers: [{ module: 12, handler: 'RecordQualificationGrade' }] },
  { id: 'j1_07', label: 'vetting.qualification_result.issued', events: ['vetting.qualification_result.issued'], consumers: [{ module: 19, handler: 'onQualificationResult' }, { module: 14, handler: 'refreshFeatures' }, { module: 22, handler: 'notify' }] },
  { id: 'j1_08', label: 'vetting.application.decided', events: ['vetting.application.decided'], consumers: [{ module: 14, handler: 'AdmitToPanel / WaitlistForPanel' }, { module: 18, handler: 'history' }, { module: 22, handler: 'decline notice S-25.6' }] },
  { id: 'j1_09', label: 'staffing.panel_membership.admitted', events: ['staffing.panel_membership.admitted'], consumers: [{ module: 19, handler: 'AssignInitialLevel' }, { module: 12, handler: 'RecordMembershipOutcome' }, { module: 22, handler: 'admission message (HO-05, R-036)' }] },
  { id: 'j1_10', label: 'staffing.offer.sent', events: ['staffing.offer.sent'], consumers: [{ module: 11, handler: 'EnsurePseudonym' }, { module: 22, handler: 'S-26.1 offer notice' }] },
  { id: 'j1_11', label: 'staffing.placement.started', events: ['staffing.placement.started'], consumers: [{ module: 15, handler: 'eligibility' }, { module: 16, handler: 'calibration' }, { module: 19, handler: 'entry' }] },
  { id: 'j1_12', label: 'quality.calibration_round.issued', events: ['quality.calibration_round.issued'], consumers: [{ module: 15, handler: 'IssueCalibrationBriefs (HO-02, R-037)' }] },
  { id: 'j1_13', label: 'work.training.completed, quality.calibration_round.completed, pay.payout_method.ready', events: ['work.training.completed', 'quality.calibration_round.completed', 'pay.payout_method.ready'], consumers: [{ module: 14, handler: 'CompleteOnboardingStep' }] },
  { id: 'j1_14', label: 'staffing.placement.ready', events: ['staffing.placement.ready'], consumers: [{ module: 15, handler: 'production queue (HO-01, R-040)' }] },
  {
    id: 'j1_15', label: 'work.brief.submitted', events: ['work.brief.submitted'],
    consumers: [{ module: 16, handler: 'sampling' }, { module: 17, handler: 'AccrueUnitPay' }],
    notAssertable: ['the row\'s third consumer, 13 usage, was struck by CF-01 (§10, 35 R-051): 13 bills hours from work.work_session.closed, not work.brief.submitted — asserted as part of e2e.handoff_14 instead'],
  },
  { id: 'j1_16', label: 'work.work_session.closed', events: ['work.work_session.closed'], consumers: [{ module: 17, handler: 'AccrueWorkTime' }, { module: 25, handler: 'exposure' }, { module: 16, handler: 'time anomaly' }] },
  { id: 'j1_17', label: 'quality.review.started', events: ['quality.review.started'], consumers: [{ module: 15, handler: 'OpenReviewSession (HO-03, R-038)' }] },
  { id: 'j1_18', label: 'quality.review.rework_requested', events: ['quality.review.rework_requested'], consumers: [{ module: 15, handler: 'MarkBriefRework' }, { module: 22, handler: 'Action needed (HO-10, R-045)' }] },
  { id: 'j1_19', label: 'quality.submission.accepted', events: ['quality.submission.accepted'], consumers: [{ module: 15, handler: 'MarkBriefAccepted' }, { module: 17, handler: 'MarkLinesAccepted' }] },
  { id: 'j1_20', label: 'quality.submission.not_accepted', events: ['quality.submission.not_accepted'], consumers: [{ module: 15, handler: 'MarkBriefNotAccepted (HO-04, R-039)' }, { module: 17, handler: 'D-26' }, { module: 22, handler: 'notification type' }] },
  { id: 'j1_21', label: 'quality.challenge.decided', events: ['quality.challenge.decided'], consumers: [{ module: 15, handler: 'brief effects' }, { module: 17, handler: 'pay effects' }, { module: 12, handler: 'application effects' }, { module: 19, handler: 'record effects' }, { module: 18, handler: 'standing effects' }, { module: 22, handler: 'notice' }] },
  { id: 'j1_22', label: 'staffing.placement.ended', events: ['staffing.placement.ended'], consumers: [{ module: 19, handler: 'FinaliseRecordEntry' }, { module: 15, handler: 'EndPlacementWork' }, { module: 18, handler: 'history' }, { module: 10, handler: 'closure re-check' }], notAssertable: ['17 was removed from this consumer column by Q-32-3 (35 R-046): lines accrue normally and the closure path covers final pay'] },
  { id: 'j1_23', label: 'record.promotion.submitted', events: ['record.promotion.submitted'], consumers: [{ module: 16, handler: 'StartCalibrationRound referee_calibration (HO-11, R-058)' }] },
  {
    id: 'j1_24', label: 'record.level.changed', events: ['record.level.changed'],
    consumers: [{ module: 16, handler: 'Referee proposal' }, { module: 14, handler: 'features' }, { module: 18, handler: 'history' }, { module: 22, handler: 'notice (HO-10)' }],
    notAssertable: ['the row marks 17 "(via GetLevel)" — a synchronous read through 19\'s query surface (03 §2.6 rule 2), not a subscription, so there is nothing in the registry to assert'],
  },
];

// ---- §4.11 Hand-off checklist (journey 2): rows 1–18 -----------------------------------------------------------

const ROWS_J2: readonly Row[] = [
  {
    id: 'j2_01', label: 'labs.lab_org.created', events: ['labs.lab_org.created'],
    consumers: [{ module: 10, handler: 'onLabOrgCreated' }],
    gaps: [{ module: 24, handler: 'support.on_lab_org_created', consequence: 'the row names the consumer by its exact registry string and its status is OK, but no support. consumer is registered for labs.lab_org.created: no account team is created for a new lab org (24 §4, L-21). Owner: 24' }],
  },
  { id: 'j2_02', label: 'labs.sow.signed', events: ['labs.sow.signed'], consumers: [{ module: 14, handler: 'onSowSigned' }, { module: 21, handler: 'planScheduleFromSow' }] },
  { id: 'j2_03', label: 'staffing.panel_spec.confirmed', events: ['staffing.panel_spec.confirmed'], consumers: [{ module: 13, handler: 'onPanelSpecConfirmed' }] },
  {
    id: 'j2_04', label: 'labs.standard_release.published / .effective',
    events: ['labs.standard_release.published', 'labs.standard_release.effective'],
    consumers: [{ module: 22, handler: 'S-26.4' }, { module: 15, handler: 'ActivateScheduledConfigs' }],
    gaps: [{ module: 16, handler: 'onReleaseEffective', consequence: 'status OK, but no quality. consumer is registered for either release event: the strata of a new Standard release are never rebuilt (16 §5.4). Owner: 16' }],
  },
  { id: 'j2_05', label: 'labs.workflow_version.saved', events: ['labs.workflow_version.saved'], consumers: [{ module: 16, handler: 'onWorkflowSaved' }] },
  { id: 'j2_06', label: 'labs.engagement.opened', events: ['labs.engagement.opened'], consumers: [{ module: 14, handler: 'onEngagementOpened' }, { module: 23, handler: 'listing pages' }, { module: 19, handler: 'CreateSectorDefault' }] },
  {
    id: 'j2_07', label: 'quality.pilot.decided', events: ['quality.pilot.decided'],
    consumers: [{ module: 13, handler: 'onPilotDecided' }],
    gaps: [{ module: 14, handler: 'onPilotDecided', consequence: 'status OK, but no staffing. consumer is registered: the A-10 prompt after a pilot decision never fires (14 §5.4). Owner: 14' }],
  },
  {
    id: 'j2_08', label: 'labs.project.phase_changed', events: ['labs.project.phase_changed'],
    consumers: [{ module: 21, handler: 'onPhaseChanged' }],
    gaps: [
      { module: 14, handler: 'onPhaseChanged', consequence: 'status OK, but no staffing. consumer is registered: the wind-down prompt on a phase change never fires (14 §5.4, journey 5). Owner: 14' },
      { module: 16, handler: 'onPhaseChanged', consequence: 'status OK, but no quality. consumer is registered: the pilot side of a phase change is never applied (16 §5.4). Owner: 16' },
    ],
  },
  { id: 'j2_09', label: 'quality.item.finalised', events: ['quality.item.finalised'], consumers: [{ module: 21, handler: 'onItemFinalised' }, { module: 13, handler: 'usage' }, { module: 15, handler: 'MarkItemFinalised' }] },
  { id: 'j2_10', label: 'delivery.batch.prepared', events: ['delivery.batch.prepared'], consumers: [{ module: 16, handler: 'onBatchPrepared' }] },
  { id: 'j2_11', label: 'quality.agreement.computed', events: ['quality.agreement.computed'], consumers: [{ module: 21, handler: 'onAgreementComputed' }] },
  { id: 'j2_12', label: 'quality.quality_alert.raised', events: ['quality.quality_alert.raised'], consumers: [{ module: 22, handler: 'S-30.2 and webhook (HO-09, R-044)' }] },
  { id: 'j2_13', label: 'delivery.batch.accepted', events: ['delivery.batch.accepted'], consumers: [{ module: 13, handler: 'onBatchAccepted' }] },
  { id: 'j2_14', label: 'delivery.batch.rework_requested', events: ['delivery.batch.rework_requested'], consumers: [{ module: 16, handler: 'onBatchReworkRequested (HO-06, R-041)' }, { module: 13, handler: 'zero-cost record' }] },
  { id: 'j2_15', label: 'delivery.batch.superseded', events: ['delivery.batch.superseded'], consumers: [{ module: 13, handler: 'invoice adjustment (HO-06, R-041)' }] },
  {
    id: 'j2_16', label: 'Stripe invoice.paid', events: [], consumers: [],
    notAssertable: ['the row\'s producer is a Stripe webhook, not a domain event: it is stored raw in platform.webhook_inbox and mapped by 13\'s anticorruption layer (26 §4.2, 32 §1.2), so 13 RecordLabPayment is a command call and has no row in the subscription registry'],
  },
  {
    id: 'j2_17', label: 'record.description.proposed', events: ['record.description.proposed'], consumers: [],
    gaps: [{ module: 22, handler: 'to lab approvers (C11)', consequence: 'the descriptor exists (packages/contracts/src/record/events.ts) but NO module subscribes to record.description.proposed. HO-10 names it one of the three rows that block MVP ("Yes for rework, description approval and extension requests") and marks itself "Resolved by 35 R-034, R-045" — the resolution did not land for this event: a lab is never asked to approve a Record description, so C11 cannot be claimed. Owner: 22' }],
  },
  { id: 'j2_18', label: 'platform.retention.executed, delivery.batch.content_deleted', events: ['platform.retention.executed', 'delivery.batch.content_deleted'], consumers: [{ module: 15, handler: 'MarkContentDeleted' }, { module: 26, handler: 'RefreshTenantSecurityProfile' }] },
];

// ---- §11 Broken hand-offs: HO-01 – HO-20 -----------------------------------------------------------------------
// Each row asserts the registration its "Fix" column promises, not the broken state §11 describes.

const ROWS_HO: readonly Row[] = [
  { id: '01', label: 'staffing.placement.ready (R-040)', events: ['staffing.placement.ready'], consumers: [{ module: 15, handler: 'work_eligibility ready_at' }] },
  { id: '02', label: 'quality.calibration_round.issued (R-037)', events: ['quality.calibration_round.issued'], consumers: [{ module: 15, handler: 'IssueCalibrationBriefs' }] },
  {
    id: '03', label: 'quality.review.started, quality.challenge.assigned (R-038)',
    events: ['quality.review.started', 'quality.challenge.assigned'],
    consumers: [{ module: 15, handler: 'OpenReviewSession' }],
    payload: [{ event: 'quality.review.started', keys: ['referee_practitioner_id'] }],
    notAssertable: [
      'the registration landed for BOTH events but the payload did not: quality.challenge.assigned declares only challenge_id, assignment_rule and decision_due_at (16 §5.3), so work.on_challenge_assigned (which gates on referee_practitioner_id === undefined) opens nothing and the second Referee\'s challenge time is never logged or paid — the C1 breach HO-03 says R-038 resolved, and Q-INV-19 in 16 §7 depends on it. 16 §5.2 says the event carries "Referee ID and decision date"; 16 §5.3 omits it. The two halves of 16 disagree, so the field is NOT asserted here and the conflict is reported.',
    ],
  },
  { id: '04', label: 'quality.submission.not_accepted (R-039)', events: ['quality.submission.not_accepted'], consumers: [{ module: 15, handler: 'MarkBriefNotAccepted' }, { module: 17, handler: 'D-26' }, { module: 22, handler: 'notification type' }] },
  { id: '05', label: 'staffing.panel_membership.admitted / .waitlisted (R-036)', events: ['staffing.panel_membership.admitted', 'staffing.panel_membership.waitlisted'], consumers: [{ module: 22, handler: 'S-25.5 / S-25.7' }] },
  { id: '06', label: 'delivery.batch.rework_requested, .superseded (R-041)', events: ['delivery.batch.rework_requested', 'delivery.batch.superseded'], consumers: [{ module: 16, handler: 'onBatchReworkRequested → RaiseLabIssue' }, { module: 13, handler: 'consumes both' }] },
  { id: '07', label: 'standing.restriction.imposed (R-042)', events: ['standing.restriction.imposed'], consumers: [{ module: 22, handler: 'rights-locked restriction notice' }] },
  { id: '08', label: 'ops.protective_lock.applied / .reviewed / .released (R-043)', events: ['ops.protective_lock.applied', 'ops.protective_lock.reviewed', 'ops.protective_lock.released'], consumers: [{ module: 10, handler: '.released and .reviewed' }, { module: 15, handler: 'eligibility' }, { module: 17, handler: 'FreezeRecentPayoutMethods' }, { module: 22, handler: 'notice type' }] },
  { id: '09', label: 'quality.quality_alert.raised, iam.sign_in.new_device (R-044)', events: ['quality.quality_alert.raised', 'iam.sign_in.new_device'], consumers: [{ module: 22, handler: 'adopts the producers\' names' }] },
  {
    id: '10', label: 'notifications promised by producers with no row in 22 §5.4 (R-034, R-045)',
    events: ['quality.review.rework_requested', 'standing.appeal.extension_requested'],
    consumers: [{ module: 22, handler: 'a subscriber per event' }],
    gaps: [{ module: 22, handler: 'record.description.proposed subscriber', event: 'record.description.proposed', consequence: 'the third of the three events HO-10 marks MVP-blocking has no subscriber in any module — see e2e.handoff_j2_17. Owner: 22' }],
    notAssertable: [
      'HO-10\'s fix is a disjunction — "22 adds a subscriber per event OR the producer changes its consumer column to in-app via query only" — so the seven non-MVP-blocking events it lists (record.level.changed, record.entry.created/.finalised, pay.late_pay.detected, pay.hold.forfeited, pay.payout_method.needs_attention, labs.invoice.overdue, standing.account_review.response_due_soon) cannot be asserted either way from the registry; only the three the row marks "Yes" are. record.level.changed is covered by e2e.handoff_j1_24.',
    ],
  },
  { id: '11', label: 'record.promotion.submitted (R-058)', events: ['record.promotion.submitted'], consumers: [{ module: 16, handler: 'StartCalibrationRound(referee_calibration)' }] },
  { id: '12', label: 'iam.account_deletion.scheduled / .cancelled (R-059)', events: ['iam.account_deletion.scheduled', 'iam.account_deletion.cancelled'], consumers: [{ module: 14, handler: 'matching gate on candidate_features' }] },
  {
    id: '13', label: 'staffing.placement.ending_notice_amended, .ending_notice_withdrawn (R-060)',
    events: ['staffing.placement.ending_notice_amended', 'staffing.placement.ending_notice_withdrawn'],
    consumers: [{ module: 17, handler: 'supersede the unpaid wind-down line' }],
    payload: [
      { event: 'staffing.placement.ending_notice_amended', keys: ['practitioner_agreement_dr_id'] },
      { event: 'staffing.placement.ending_notice_withdrawn', keys: ['practitioner_agreement_dr_id'] },
    ],
  },
  { id: '14', label: 'staffing.placement.ending_notice_amended / .withdrawn → 13 (R-060, R-094; CF-01)', events: ['pay.pay_line.accepted'], consumers: [{ module: 13, handler: 'bill wind-down from pay.pay_line.accepted (line_type wind_down)' }], notAssertable: ['CF-01/R-094 moved 13\'s wind-down billing off 14\'s notice events onto pay.pay_line.accepted, so the row is asserted against that event rather than the two notice events it names'] },
  {
    id: '15', label: 'content.document_request.submitted (R-061)', events: ['content.document_request.submitted'], consumers: [],
    gaps: [{ module: 24, handler: 'link the request to the lab\'s tickets view', consequence: 'the only consumer registered for content.document_request.submitted is comms.notify_from_catalogue; there is no support. consumer. R-061\'s fix is a disjunction ("24 consumer … or 23 drops 24 from its consumer column") and 23 §5.3 still names 24, so the hand-off is open: a lab\'s diligence document request never reaches its account team on L-25 (§4.9). Owner: 23/24 to pick a branch' }],
  },
  {
    id: '16', label: 'pay.pay_run.prepared / .sent / .late, pay.payout.failed / .returned, pay.late_pay.detected, pay.reconciliation.exception_raised, pay.hold.created, pay.dispute.opened (R-035)',
    events: [], consumers: [],
    notAssertable: ['R-035\'s fix is explicitly a choice not yet made — "Decide one source: either 25 consumes the pay events, or 17 drops 25 from its columns and A-01 reads pay.ListPayRuns / ListDisputesAndHolds". Neither branch is a registration this suite can require. Today no ops. consumer is registered for any of the nine events, which is the second branch; it becomes assertable once 17 §5.3\'s consumer column is settled.'],
  },
  {
    id: '17', label: 'ops.case.restriction_approved, ops.case.closed (R-062)',
    events: ['ops.case.restriction_approved', 'ops.case.closed'], consumers: [],
    gaps: [{ module: 16, handler: 'close the linked authenticity_investigations', consequence: 'HO-17 says "Resolved by 35 R-062. 16 consumes both" and it did not land: no quality. consumer is registered for either event, and ops.case.restriction_approved has no consumer in any module, so an A-15 authenticity investigation stays open after its T&S case closes (§6). Owner: 16' }],
  },
  {
    id: '18', label: 'platform.maintenance_window.changed (R-063)', events: ['platform.maintenance_window.changed'], consumers: [],
    notAssertable: ['R-063\'s fix is a disjunction ("Add the consumers or drop them from 26\'s column"), so neither 17 nor 22 can be required here. Today neither is registered, which is the second branch; the row notes the risk is low because ScheduleMaintenanceWindow refuses overlaps with pay runs.'],
  },
  { id: '19', label: 'platform.incident.updated (R-064, R-131)', events: ['platform.incident.updated'], consumers: [{ module: 22, handler: 'tenant-affecting incident notices (C16)' }] },
  {
    id: '20', label: 'labs.engagement.requirements_changed (R-053)', events: ['labs.engagement.requirements_changed'],
    consumers: [{ module: 12, handler: 'client-required steps on open applications' }],
    notAssertable: ['R-053\'s fix is a disjunction: "13 publishes it from engagement requirement changes (or 12 drops the handler …)". 12\'s handler is registered, which is the first branch, so this test asserts that; whether 13 ever *emits* the event is a producer fact the subscription registry cannot show, and is not asserted here.'],
  },
];

const ROWS: readonly Row[] = [...ROWS_J1, ...ROWS_J2, ...ROWS_HO];

// ---- The registry -----------------------------------------------------------------------------------------------

let subs: readonly Sub[] = [];

beforeAll(async () => {
  // Loading the composition root loads all seventeen modules; measured at ~13 s, hence the explicit timeout.
  const mod = await import('../../src/server/composition');
  subs = (mod as unknown as { subscriptions: readonly Sub[] }).subscriptions;
  expect(subs.length).toBeGreaterThan(0);
}, 180_000);

function consumersFor(event: string): readonly string[] {
  return subs.filter((s) => s.descriptor.type === event).map((s) => s.consumer);
}
function registered(events: readonly string[], module: number): boolean {
  const prefix = `${SCHEMA[module] as string}.`;
  return events.some((e) => consumersFor(e).some((c) => c.startsWith(prefix)));
}
function titleOf(row: Row): string {
  const bits = [row.label];
  if (row.gaps?.length) bits.push(`KNOWN GAP: ${row.gaps.map((g) => `${g.module} ${g.handler}`).join('; ')}`);
  if (row.notAssertable?.length) bits.push('partly not assertable from the registry');
  if (row.consumers.length === 0 && !row.gaps?.length) bits.push('NOT ASSERTABLE from the registry');
  return bits.join(' — ');
}

describe('e2e.handoff', () => {
  it('e2e.handoff_row_census — the table holds every row of 32 §3.12, §4.11 and §11, each exactly once', () => {
    expect(ROWS_J1.map((r) => r.id)).toEqual(Array.from({ length: 24 }, (_, i) => `j1_${String(i + 1).padStart(2, '0')}`));
    expect(ROWS_J2.map((r) => r.id)).toEqual(Array.from({ length: 18 }, (_, i) => `j2_${String(i + 1).padStart(2, '0')}`));
    expect(ROWS_HO.map((r) => r.id)).toEqual(Array.from({ length: 20 }, (_, i) => String(i + 1).padStart(2, '0')));
    expect(ROWS).toHaveLength(62);
    // Every row is in exactly one of three states, and the three cover all 62 — no row can fall between them.
    const asserts = ROWS.filter((r) => r.consumers.length > 0 || (r.payload?.length ?? 0) > 0);
    const gapOnly = ROWS.filter((r) => r.consumers.length === 0 && (r.payload?.length ?? 0) === 0 && (r.gaps?.length ?? 0) > 0);
    const nothing = ROWS.filter((r) => r.consumers.length === 0 && (r.payload?.length ?? 0) === 0 && (r.gaps?.length ?? 0) === 0);
    expect(asserts.length + gapOnly.length + nothing.length).toBe(62);
    // Every row that asserts nothing at all must say why, in its own title.
    for (const r of nothing) expect(r.notAssertable?.length ?? 0, `row ${r.id} asserts nothing and gives no reason`).toBeGreaterThan(0);
    // Printed so this suite's coverage is visible in the run, not only in this file.
    report(
      `e2e.handoff: 62 rows — ${asserts.length} assert a registration or a payload (${asserts.filter((r) => (r.gaps?.length ?? 0) > 0).length} of them also record a gap), ` +
        `${gapOnly.length} record only a gap, ${nothing.length} are not assertable from the registry: ${nothing.map((r) => r.id).join(', ')}`,
    );
  });

  for (const row of ROWS) {
    it(`e2e.handoff_${row.id} — ${titleOf(row)}`, () => {
      for (const c of row.consumers) {
        expect(registered(row.events, c.module), `${row.label}: no ${SCHEMA[c.module] as string}. consumer (${c.module} ${c.handler}) is registered for ${row.events.join(' | ')}; registered: ${row.events.flatMap((e) => consumersFor(e)).join(', ') || '(none)'}`).toBe(true);
      }
      for (const g of row.gaps ?? []) {
        const where = g.event === undefined ? row.events : [g.event];
        expect(registered(where, g.module), `${g.event ?? row.label}: ${SCHEMA[g.module] as string}. IS now registered — this row's gap is fixed, so update the table in handoffs.test.ts. ${g.consequence}`).toBe(false);
      }
      if (row.family) {
        const prefix = `${SCHEMA[row.family.module] as string}.`;
        expect(
          subs.some((s) => s.consumer.startsWith(prefix) && s.descriptor.producer === row.family?.producer),
          `${row.label}: no ${prefix} consumer subscribes to any ${row.family.producer}. event`,
        ).toBe(true);
      }
      for (const p of row.payload ?? []) {
        const d = subs.find((s) => s.descriptor.type === p.event)?.descriptor;
        expect(d, `${p.event}: no descriptor reachable through the registry`).toBeDefined();
        const declared = Object.keys((d as Descriptor).payload.shape);
        for (const k of p.keys) {
          expect(declared, `${p.event}: the resolution promises ${k} in the payload; declared keys are ${declared.join(', ')}`).toContain(k);
        }
      }
      for (const why of row.notAssertable ?? []) expect(why.length).toBeGreaterThan(0);
    });
  }
});

// -----------------------------------------------------------------------------------------------------------------
// The global half: "the payload carries the fields it reads" over all 529 subscriptions, not only the 62 rows.
// -----------------------------------------------------------------------------------------------------------------
/**
 * `32` §11 asks the hand-off test to assert "that the payload carries the fields it reads". Read literally — every
 * payload key a handler touches must be declared — that is wrong here, because a tolerant read of an absent key is
 * correct by design and common: `modules/standing/src/subscribers.ts` has `s(e.payload['x'])` (null when absent)
 * and `id(p['practitioner_id']) ?? subject(e)` (the envelope's `subject_practitioner_id` is the real source).
 * 53 of the 529 subscriptions read at least one undeclared key and almost all of them are those two patterns, so
 * a test on "reads ⊆ declared" would be a tripwire nobody could keep.
 *
 * WHAT IS ASSERTED INSTEAD: the handler must behave the same whether or not the undeclared keys are present,
 * because the producer's declared payload is all the producer promises. The oracle is a **differential**:
 *
 *   1. GENERATE a payload from the producer's own descriptor (`z.toJSONSchema` → a value per declared key) and
 *      prove it with `descriptor.payload.safeParse`. A descriptor whose generated payload does not parse is
 *      reported, never skipped, because a probe that silently stops exercising anything is worth nothing.
 *   2. DISCOVER which undeclared keys the handler reads, with a proxy that passes JS intrinsics through to the
 *      real object (so `payload.constructor`, which `comms.webhook_fanout` touches on seven events, cannot show
 *      up as a field).
 *   3. FAITHFUL run: a plain object holding exactly the declared keys — which is what the producer emits.
 *   4. FULL runs: the same object plus the undeclared keys, one value-neutral candidate at a time.
 *
 * A finding needs FAITHFUL and some FULL to end differently. Since the two runs share one generator, one envelope
 * and one fixed candidate set, and neither can reach a clock, a socket or a database, **the only difference
 * between them is the presence of the undeclared keys** — so a difference is proof that the handler depends on a
 * field its producer does not promise. Anything the generator gets wrong shows up in both runs and is reported
 * in neither. That is why this cannot cry wolf.
 *
 * The run ends at the first property access on the `CommandEnvironment`, which `executeCommand` reaches only
 * AFTER `definition.input.safeParse` and `definition.authorize` (`packages/kernel/src/command.ts`). So the
 * outcome classes are exactly: the handler's own command accepted the mapped input (`stop:*`), the handler chose
 * to do nothing (`no-op`), the command refused the input (`err:…INPUT_INVALID`), or the mapping threw.
 *
 * Two classes are asserted, both deterministic and offline:
 *
 *   - **required read** — FAITHFUL is refused or throws and some FULL is accepted. This is the `String(e.payload
 *     ['ending_notice_id'])` shape: an absent key becomes the literal string `"undefined"`, fails a uuid parse or
 *     a `toUuid` conversion, and the person sees `<MODULE>.INTERNAL` (`packages/kernel/src/actor.ts`), which is
 *     how this class of bug survives.
 *   - **gated read** — FAITHFUL does nothing (or is refused) while some FULL reaches the command. The handler is
 *     dead, or takes a lesser path, for every event the producer actually emits.
 *
 * KNOWN LIMITS, so the test is not read as stronger than it is (OWED, reported with this suite):
 *   - The candidate values are deliberately domain-free, so a handler gated on a *particular* string the producer
 *     never sends (`e.payload['scope_kind'] === 'batch'`) is only caught when some other descriptor declares that
 *     key and supplies a plausible value. Three defects found by reading `25` §5.3, `23` §5.4 and `26` §5.3 by
 *     hand were invisible to this probe for that reason.
 *   - A required read whose `"undefined"` still satisfies the command's input schema (a bare `z.string()` that
 *     only a uuid column downstream rejects) is not reachable without a database.
 *   - Every descriptor is `.passthrough()` (`packages/contracts/src/<module>/events.ts`), so an undeclared key CAN reach
 *     a consumer if the producer emits one it never declared. A finding here is then "the contract is
 *     under-declared" rather than "the consumer is dead" — both are defects, and both are fixed by declaring the
 *     field, which is what `35` R-146 means by "the payload carries the fields it reads".
 */
const UUID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301';
const ISO = '2026-01-01T00:00:00.000Z';
const HEX64 = 'a'.repeat(64);
type JS = Record<string, unknown>;

/** Strings tried against a `pattern` the generator cannot synthesise from. */
const PATTERN_CANDIDATES = [UUID, HEX64, ISO, '2026-01-01', 'C1', 'M-01', 'E-05', 'GB', 'GBP', 'gbp', 'en', '1', '1000', 'probe', 'probe@example.test', 'https://example.test/probe'];

/** Values an undeclared key is given in the FULL runs. Value-neutral on purpose: see KNOWN LIMITS above. */
const CANDIDATES: readonly unknown[] = [UUID, ISO, 1, true, 'probe', [UUID], { id: UUID }, HEX64, null];

/**
 * A value for a key no descriptor declares, from the naming conventions `00` §7 and §10 hold to throughout the
 * contracts (`*_sha256` is always `/^[0-9a-f]{64}$/`, `*_id` an entity id, `*_at` an instant). This only widens
 * what the FULL runs can reach; a finding still needs the FAITHFUL/FULL difference, so it cannot invent one.
 */
function byConvention(key: string): unknown {
  if (key.endsWith('_sha256')) return HEX64;
  if (key.endsWith('_ids')) return [UUID];
  if (key.endsWith('_id')) return UUID;
  if (key.endsWith('_at')) return ISO;
  if (key.endsWith('_on')) return '2026-01-01';
  if (/_(count|seconds|bps|days|no)$/.test(key)) return 1;
  return UUID;
}

/** Keys that are JavaScript, not payload fields. `payload.constructor` is read by `comms.webhook_fanout`. */
const INTRINSIC = new Set(['constructor', 'prototype', '__proto__', 'then', 'catch', 'finally', 'toJSON', 'toString', 'valueOf', 'hasOwnProperty', 'inspect', 'length', 'name', 'call', 'apply', 'bind', 'nodeType', '$$typeof']);

/** `00` §10 typed ids: `^(?:run|bat)_[CROCKFORD]{26}$` → `run_00000000000000000000000000`. */
function fromPattern(pattern: string): string | null {
  const m = /^\^\(\?:([a-z0-9_|]+)\)_\[[^\]]+\]\{26\}\$$/.exec(pattern);
  if (m) return `${(m[1] as string).split('|')[0] as string}_${'0'.repeat(26)}`;
  const m2 = /^\^([a-z0-9]+)_\[[^\]]+\]\{26\}\$$/.exec(pattern);
  if (m2) return `${m2[1] as string}_${'0'.repeat(26)}`;
  return null;
}

/** One deterministic value per JSON Schema node. No randomness, no clock: the two runs must agree bit for bit. */
function gen(s: JS | undefined, depth = 0): unknown {
  if (!s || depth > 6) return UUID;
  if ('const' in s) return s['const'];
  if (Array.isArray(s['enum'])) return (s['enum'] as unknown[])[0];
  if (Array.isArray(s['anyOf'])) return gen((s['anyOf'] as JS[])[0], depth + 1);
  if (Array.isArray(s['oneOf'])) return gen((s['oneOf'] as JS[])[0], depth + 1);
  let t = s['type'];
  if (Array.isArray(t)) t = (t as string[]).find((x) => x !== 'null') ?? 'null';
  if (t === undefined) return UUID;
  switch (t) {
    case 'null': return null;
    case 'boolean': return true;
    case 'integer': case 'number': {
      const min = typeof s['minimum'] === 'number' ? s['minimum'] : 1;
      return min > 1 ? min : 1;
    }
    case 'array': {
      const min = typeof s['minItems'] === 'number' ? s['minItems'] : 1;
      return Array.from({ length: Math.max(1, min) }, () => gen(s['items'] as JS | undefined, depth + 1));
    }
    case 'object': {
      const out: Record<string, unknown> = {};
      const props = (s['properties'] ?? {}) as Record<string, JS>;
      for (const [k, v] of Object.entries(props)) out[k] = gen(v, depth + 1);
      if (Object.keys(props).length === 0 && s['additionalProperties']) out['probe_key'] = UUID;
      return out;
    }
    default: {
      const fmt = s['format'];
      if (fmt === 'uuid' || fmt === 'guid') return UUID;
      if (fmt === 'date-time') return ISO;
      if (fmt === 'date') return '2026-01-01';
      if (fmt === 'time') return '00:00:00';
      if (fmt === 'duration') return 'P1D';
      if (fmt === 'email') return 'probe@example.test';
      if (fmt === 'uri' || fmt === 'url') return 'https://example.test/probe';
      if (fmt === 'ipv4') return '127.0.0.1';
      if (typeof s['pattern'] === 'string') {
        const synth = fromPattern(s['pattern']);
        if (synth !== null) return synth;
        const re = new RegExp(s['pattern']);
        return PATTERN_CANDIDATES.find((c) => re.test(c)) ?? 'probe';
      }
      const min = typeof s['minLength'] === 'number' ? s['minLength'] : 1;
      return 'probe'.padEnd(Math.max(1, min), 'x');
    }
  }
}

/** Thrown by the probe environment: the handler got past its command's input check and tried to do work. */
class ProbeStop extends Error {
  constructor(readonly at: string) {
    super(`probe stop at env.${at}`);
  }
}
const probeEnv = (): unknown => new Proxy({}, { get(_t, p) { throw new ProbeStop(String(p)); } });

/** `00` §9.1. Every id is a well-formed v4 uuid: a malformed envelope would itself fail the consumers' schemas. */
function envelope(d: Descriptor, payload: unknown): unknown {
  return {
    id: 'aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaa1', type: d.type, version: d.version, occurred_at: ISO,
    producer: { module: d.producer, release: 'probe' },
    aggregate: { type: 'probe', id: 'aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaa2' },
    actor: { kind: 'system', id: null, job: 'probe' },
    tenant_id: 'aaaaaaa3-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
    subject_practitioner_id: 'aaaaaaa4-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
    decision_record_id: 'aaaaaaa5-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
    correlation_id: 'aaaaaaa6-aaaa-4aaa-8aaa-aaaaaaaaaaa6',
    causation_id: null, pii: d.pii, payload,
  };
}

type Outcome = { readonly cls: 'accepted' | 'no-op' | 'refused' | 'threw'; readonly detail: string };

async function outcomeOf(sub: Sub, payload: unknown): Promise<Outcome> {
  try {
    const r = await sub.handle(probeEnv(), envelope(sub.descriptor, payload));
    if (r.ok) return { cls: 'no-op', detail: 'ok(undefined): the handler chose to do nothing' };
    const issues = r.error?.details?.issues;
    const detail = `${r.error?.code ?? 'unknown'}${issues ? ` ${JSON.stringify(issues).slice(0, 240)}` : ''}`;
    return { cls: /INPUT_INVALID/.test(detail) ? 'refused' : 'no-op', detail };
  } catch (e) {
    if (e instanceof ProbeStop) return { cls: 'accepted', detail: e.message };
    return { cls: 'threw', detail: e instanceof Error ? `${e.constructor.name}: ${e.message}`.slice(0, 240) : String(e).slice(0, 240) };
  }
}

interface Probe {
  readonly key: string;
  readonly undeclared: readonly string[];
  readonly faithful: Outcome;
  readonly fulls: readonly { readonly candidate: string; readonly outcome: Outcome }[];
}

/**
 * Differences this build still carries. Each needs a change outside this suite's reach; each is reported with the
 * document that settles it, or as owed where no document does. A fixed entry turns the test red, which is the
 * point: the list has to be shrunk deliberately.
 */
const KNOWN_UNDECLARED: Readonly<Record<string, string>> = {
  'iam.on_message_bounced|comms.message.bounced':
    'reads recipient_address_sha256 and contact_point_id; 22 §5.3 declares message_id, recipient_user_id, bounce_type, type_key only, so the handler always returns ok() and a hard-bounced address never sets contact_points.is_bouncing (10 §3 line "Set by onMessageBounced", MarkContactPointBouncing takes contactPointId, R-049). OWED: the documents do not say whether 22 adds contact_point_id or 10 resolves it from recipient_user_id.',
  'profile.on_offer_accepted|staffing.offer.accepted':
    'gated on requires_background_check === true; 14 emits offer_id, engagement_id, practitioner_id, revision_no (modules/staffing/src/commands/accept-offer.ts), so RequireBackgroundCheck never runs and a client-required check is never raised (11 §4, §5.4). 11 §5.3 puts the "engagement requires check" test in the COMMAND\'s guard, and the command does not implement it. OWED: either 14 adds the flag (reported to 14 in profile/src/subscribers.ts) or RequireBackgroundCheck reads the engagement requirement itself.',
  'work.on_ceiling_sample_requested|quality.ceiling_sample.requested':
    'gated on Array.isArray(practitioner_ids); 16 §5.3 is normative and the payload is run_id, project_id, standard_version_id, item_ids, raters_per_item, field_id — the raters are 15\'s to choose from field_id and raters_per_item. So IssueCeilingBriefs never runs and no ceiling measurement is ever sampled. Fix belongs in modules/work (drop the gate and pick raters); owner: 15.',
  'work.on_challenge_assigned|quality.challenge.assigned':
    'gated on referee_practitioner_id !== undefined; 16 §5.3 declares challenge_id, assignment_rule, decision_due_at. HO-03 claims R-038 resolved this; the handler landed, the payload did not, so the second Referee\'s challenge time is never logged or paid (C1, 16 Q-INV-19). 16 §5.2 says the event carries the Referee ID and §5.3 omits it: 16 contradicts itself. Fix belongs to 16 (declare and emit it); owner: 16.',
  'labs.on_item_finalised|quality.item.finalised':
    'needs project_id and answers LABS.DEPENDENCY_UNAVAILABLE without it; 16 §5.3 declares item_verdict_id, item_id, version_no, how_reached, supersedes_id and names 13 a consumer "(usage)". So every per-item SOW\'s production_items usage line is lost and the event retries to the dead letter (26 §4.1), although 32 §4.11 row 9 says OK. 13\'s own batch handlers fall back to delivery.GetBatch for exactly this (labs/src/subscribers.ts batchProject), so the contained fix is the same fallback — modules/labs is owned elsewhere. OWED: 16 adds project_id, or 13 resolves it from quality.',
  'content.on_agreement_computed|quality.agreement.computed':
    'reads supersedes_snapshot_id ?? snapshot_id; 16 §5.3 declares run_id, project_id?, "scopes summary", as_of and 16 emits run_id, project_id?, as_of, scope_kind, delivery_batch_id?, snapshot_count — no snapshot id either way. 23 §5.4 requires the effect ("mark expert_ceiling drafts citing a superseded snapshot as stale"), so the hand-off cannot work. OWED: 16 adds the superseded snapshot ids, or 23 reads them from 16.',
  'content.on_engagement_listing_closed|labs.engagement.closed':
    '13 declares engagement_id and close_reason only, so no field page route tag can be revalidated on close; the handler still revalidates the field-independent list and sitemap tags. 23 §5.4 asks for the field pages on both events. OWED: 13 adds field_ids to .closed, or 23 resolves them from the engagement.',
};

describe('e2e.handoff_payload_contract', () => {
  let probes: readonly Probe[] = [];
  let genFailures: readonly string[] = [];

  beforeAll(async () => {
    expect(subs.length).toBeGreaterThan(0);
    /** A value for a key this descriptor does not declare, taken from any descriptor that DOES declare it. */
    const borrowed = new Map<string, unknown>();
    for (const s of subs) {
      for (const [k, v] of Object.entries(s.descriptor.payload.shape)) {
        if (!borrowed.has(k)) borrowed.set(k, gen(z.toJSONSchema(v as z.ZodType, { io: 'input', unrepresentable: 'any' }) as JS));
      }
    }

    const out: Probe[] = [];
    const bad: string[] = [];
    for (const sub of subs) {
      const key = `${sub.consumer}|${sub.descriptor.type}`;
      const declared = Object.keys(sub.descriptor.payload.shape);
      let base: Record<string, unknown>;
      try {
        base = gen(z.toJSONSchema(sub.descriptor.payload, { io: 'input', unrepresentable: 'any' }) as JS) as Record<string, unknown>;
      } catch (e) {
        bad.push(`${key}: toJSONSchema threw ${String(e).slice(0, 120)}`);
        continue;
      }
      const parsed = sub.descriptor.payload.safeParse(base);
      if (!parsed.success) {
        bad.push(`${key}: the generated payload fails the descriptor's own schema — ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).slice(0, 3).join('; ')}`);
        continue;
      }

      const read = new Set<string>();
      const spy = new Proxy({ ...base }, {
        get(t, p, r) {
          if (typeof p === 'string' && !INTRINSIC.has(p) && !(p in t)) {
            read.add(p);
            return borrowed.get(p) ?? byConvention(p);
          }
          return Reflect.get(t, p, r);
        },
      });
      await outcomeOf(sub, spy);
      const undeclared = [...read].filter((k) => !declared.includes(k));

      const faithful = await outcomeOf(sub, { ...base });
      const fulls: { candidate: string; outcome: Outcome }[] = [];
      if (undeclared.length > 0) {
        for (const c of CANDIDATES) {
          const p: Record<string, unknown> = { ...base };
          for (const k of undeclared) p[k] = c;
          fulls.push({ candidate: JSON.stringify(c) ?? 'undefined', outcome: await outcomeOf(sub, p) });
        }
        // One more run giving EACH undeclared key the value some other descriptor declares it with, so a handler
        // that needs two keys of different shapes at once (a sha256 and a uuid) is not missed. Still registry-
        // derived, so no domain value is invented here.
        const perKey: Record<string, unknown> = { ...base };
        for (const k of undeclared) perKey[k] = borrowed.get(k) ?? byConvention(k);
        fulls.push({ candidate: `per-key values borrowed from the registry (${undeclared.map((k) => `${k}=${JSON.stringify(perKey[k])}`).join(', ')})`, outcome: await outcomeOf(sub, perKey) });
      }
      out.push({ key, undeclared, faithful, fulls });
    }
    probes = out;
    genFailures = bad;
  }, 180_000);

  it('e2e.handoff_payload_contract_probe — every subscription is exercised with a payload its own descriptor accepts', () => {
    expect(genFailures, `the probe could not build a descriptor-valid payload for these, so they were NOT exercised:\n${genFailures.join('\n')}`).toEqual([]);
    expect(probes).toHaveLength(subs.length);
    report(`e2e.handoff_payload_contract: ${probes.length} subscriptions exercised, ${probes.filter((p) => p.undeclared.length > 0).length} read at least one undeclared payload key`);
  });

  it('e2e.handoff_payload_contract_no_throw — no consumer throws on a payload its producer can emit', () => {
    const threw = probes.filter((p) => p.faithful.cls === 'threw').map((p) => `${p.key}: ${p.faithful.detail} (undeclared reads: ${p.undeclared.join(', ') || 'none'})`);
    // A throw escapes platform.deliver_event: the consumer receipt retries to the dead letter (A-29) and the
    // person sees <MODULE>.INTERNAL. `toUuid(String(e.payload['x']))` on an absent x throws exactly here.
    expect(threw, `consumers that throw on a descriptor-valid payload:\n${threw.join('\n')}`).toEqual([]);
  });

  it('e2e.handoff_payload_contract_required_read — no consumer needs a payload field its producer does not declare', () => {
    const bad: string[] = [];
    for (const p of probes) {
      if (p.faithful.cls !== 'refused' && p.faithful.cls !== 'threw') continue;
      const fixed = p.fulls.find((f) => f.outcome.cls === 'accepted');
      if (fixed === undefined) continue;
      const known = KNOWN_UNDECLARED[p.key];
      const line = `${p.key} needs ${p.undeclared.join(', ')}: without them the handler's own command answers "${p.faithful.detail}"; with ${fixed.candidate} it is accepted.`;
      bad.push(known === undefined ? line : `${line} [recorded: ${known}]`);
    }
    expect(bad, `a required read of an undeclared field (the \`String(e.payload['x'])\` → "undefined" shape):\n${bad.join('\n')}`).toEqual([]);
  });

  it('e2e.handoff_payload_contract_gated_read — no consumer is gated on a payload field its producer does not declare', () => {
    const unexpected: string[] = [];
    const recorded: string[] = [];
    for (const p of probes) {
      if (p.faithful.cls === 'accepted' || p.faithful.cls === 'threw') continue;
      const acts = p.fulls.find((f) => f.outcome.cls === 'accepted');
      if (acts === undefined) continue;
      const line = `${p.key} is gated on ${p.undeclared.join(', ')}: on the payload its producer declares the handler ${p.faithful.cls === 'no-op' ? 'does nothing' : `is refused (${p.faithful.detail})`}; with ${acts.candidate} it reaches its command.`;
      if (KNOWN_UNDECLARED[p.key] === undefined) unexpected.push(line);
      else recorded.push(`${p.key} — ${KNOWN_UNDECLARED[p.key] as string}`);
    }
    // Printed, not swallowed: the recorded differences are the open hand-offs this suite found.
    if (recorded.length > 0) report(`e2e.handoff_payload_contract: ${recorded.length} recorded gated reads:\n  ${recorded.join('\n  ')}`);
    expect(unexpected, `a consumer gated on a field its producer does not declare, and not recorded in KNOWN_UNDECLARED:\n${unexpected.join('\n')}`).toEqual([]);
    // Every recorded entry must still be reachable; a stale entry means the fix landed and the record should go.
    const live = new Set(probes.filter((p) => p.faithful.cls !== 'accepted' && p.fulls.some((f) => f.outcome.cls === 'accepted')).map((p) => p.key));
    const stale = Object.keys(KNOWN_UNDECLARED).filter((k) => !live.has(k));
    expect(stale, `KNOWN_UNDECLARED entries the probe no longer reproduces — delete them and record the fix:\n${stale.join('\n')}`).toEqual([]);
  });
});
