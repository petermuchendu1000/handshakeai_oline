/**
 * Typed query descriptors of module 17 (17 §5.2; 37 §3). Hand-written beside the generated `queries.ts` names; the
 * generator never overwrites this file. Other modules call these by descriptor through the query registry
 * (`ctx.query(GetPayOwed, tx, input)`), never by importing @pantheons/pay. Money is minor units as a decimal string
 * plus an ISO 4217 code (00 §7.1); instants are ISO strings; IDs are database UUIDs.
 */
import { queryDescriptor, timeZoneOrUtcSchema } from '@pantheons/kernel';
import { z } from 'zod';

/**
 * A time zone in a query **output** coerces to UTC rather than refusing (`timeZoneOrUtcSchema`), the opposite of
 * the rule a chosen input gets. See ADR-0037. `executeQuery` returns `output.data`, so the coercion is what the
 * reader is handed and no renderer can be passed a zone `Intl.DateTimeFormat` throws on; a refusal would instead
 * fail the whole query for a reader that did not write the row and cannot fix it, over one stored string that
 * only decides how a date reads. The owning module refuses a bad zone at the write.
 */
const timeZone = timeZoneOrUtcSchema;

const uuid = z.uuid();
const minor = z.string().regex(/^(0|[1-9][0-9]*)$/);
const currency = z.string().regex(/^[A-Z]{3}$/);
const instant = z.string().min(1);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const sha = z.string().regex(/^[0-9a-f]{64}$/);
const int = z.number().int();
const nonneg = z.number().int().nonnegative();

export const lineTypeSchema = z.enum([
  'brief_time', 'brief_unit', 'overrun_top_up', 'qualification_time', 'training_time', 'calibration_time', 'review_time',
  'screening_time', 'standby_time', 'outage_credit', 'fixed_unit', 'protected_premium', 'wind_down', 'late_credit',
  'referral_bonus', 'adjustment_credit', 'adjustment_debit',
]);
export const lineStatusSchema = z.enum(['submitted', 'accepted', 'held', 'released', 'included', 'paid', 'forfeited', 'carried_forward', 'superseded']);
export const paySubjectSchema = z.enum([
  'pairwise', 'ranked', 'rubric_grade', 'rubric_author', 'reference_response', 'code', 'qualification', 'training', 'calibration',
  'referee_review', 'screening', 'standby', 'background_check', 'reference_letter', 'counselling_session', 'contribution',
]);
export const levelSchema = z.enum(['practitioner', 'senior_practitioner', 'referee', 'standards_author', 'panel_lead']);
export const rateUnitSchema = z.enum(['hour', 'brief', 'item', 'review', 'module', 'unit']);
export const statementStatusSchema = z.enum(['scheduled', 'processing', 'paid', 'late_credited', 'returned']);

const balance = z.object({ currency, submittedMinor: minor, acceptedMinor: minor, heldMinor: minor, inPaymentMinor: minor });

export const statementSummarySchema = z.object({
  statementId: uuid,
  ref: z.string(),
  kind: z.enum(['cycle', 'supplementary', 'correction']),
  cycleId: uuid.nullable(),
  periodStartAt: instant.nullable(),
  cutoffAt: instant.nullable(),
  scheduledPayOn: date,
  publishedAt: instant,
  currency,
  grossMinor: minor,
  creditsMinor: minor,
  heldMinor: minor,
  debitsMinor: minor,
  netMinor: minor,
  paidSeconds: nonneg,
  status: statementStatusSchema,
});
export type StatementSummary = z.infer<typeof statementSummarySchema>;

const rateCard = z.object({
  rateCardId: uuid,
  rateMethodId: uuid,
  rateMethodVersionId: uuid,
  versionNo: int,
  paySubject: paySubjectSchema,
  fieldId: uuid.nullable(),
  level: levelSchema.nullable(),
  payLocationGroup: z.string(),
  rateMinor: minor,
  rateUnit: rateUnitSchema,
  currency,
  estimateMinSeconds: nonneg.nullable(),
  estimateMaxSeconds: nonneg.nullable(),
  capSeconds: nonneg.nullable(),
  overrunCapKind: z.enum(['multiple_of_estimate_max', 'fixed_per_subject']),
  overrunCapMultipleBps: int.nullable(),
  protectedPremiumBps: nonneg,
});
export type RateCardView = z.infer<typeof rateCard>;

export const railViewSchema = z.object({
  payRailId: uuid,
  countryCode: z.string().length(2),
  rail: z.enum(['stripe_connect', 'stripe_global_payouts', 'wise']),
  sourceCurrency: currency,
  payoutCurrency: currency,
  fee: z.object({ fixedMinor: minor, fixedCurrency: currency, bps: nonneg, fxBps: nonneg }).nullable(),
  feeBorneBy: z.enum(['platform', 'practitioner']),
  speedMinBusinessDays: nonneg,
  speedMaxBusinessDays: nonneg,
  priority: int,
  status: z.enum(['planned', 'active', 'suspended', 'retiring', 'retired']),
  retireOn: date.nullable(),
});
export type RailView = z.infer<typeof railViewSchema>;

const methodView = z.object({
  payoutMethodId: uuid,
  payRailId: uuid,
  rail: z.string(),
  payoutCurrency: currency,
  displayHint: z.string().nullable(),
  status: z.enum(['pending_setup', 'verifying', 'ready', 'needs_attention', 'disabled', 'removed']),
  priority: z.union([z.literal(1), z.literal(2)]),
  eligibleFromAt: instant,
  changedAt: instant,
  requirements: z.array(z.string()),
  statusReasonCode: z.string().nullable(),
  frozen: z.boolean(),
});
export type PayoutMethodView = z.infer<typeof methodView>;

const taxProfileView = z.object({
  taxProfileId: uuid,
  formType: z.enum(['w9', 'w8ben', 'none_required']),
  collectedVia: z.enum(['stripe_connect', 'in_app']),
  status: z.enum(['submitted', 'validating', 'valid', 'invalid', 'expiring', 'expired', 'superseded']),
  signedAt: instant.nullable(),
  validUntilOn: date.nullable(),
  treatyClaimed: z.boolean(),
  invalidReasonCode: z.string().nullable(),
  hasDocument: z.boolean(),
});

const holdView = z.object({
  holdId: uuid,
  amountMinor: minor,
  currency,
  basisType: z.enum(['account_review', 'ts_case', 'pay_dispute', 'review']),
  basisId: uuid,
  status: z.enum(['proposed', 'active', 'resolved', 'rejected']),
  activatedAt: instant.nullable(),
  lineCount: nonneg,
});

const cycleView = z.object({ cycleId: uuid, periodStartAt: instant, cutoffAt: instant, scheduledPayOn: date, sendNotBeforeAt: instant, status: z.enum(['open', 'closed', 'paid']) });
export type CycleView = z.infer<typeof cycleView>;

const actionStrip = z
  .object({
    kind: z.enum(['payout_returned', 'payout_failed', 'method_missing', 'method_needs_attention', 'tax_missing', 'tax_expiring', 'held']),
    tone: z.enum(['restricted', 'notice', 'review']),
    amountMinor: minor.nullable(),
    currency: currency.nullable(),
    date: date.nullable(),
    href: z.string(),
  })
  .nullable();

// ---------------------------------------------------------------------------------------------------------------
// Practitioner queries
// ---------------------------------------------------------------------------------------------------------------

export const GetPayOverview = queryDescriptor({
  name: 'pay.GetPayOverview',
  input: z.object({}),
  output: z.object({
    asOf: instant,
    payee: z.object({ countryCode: z.string(), contractCurrency: currency, status: z.enum(['active', 'closure_pending', 'closed']), paidThisYearBasis: z.enum(['calendar_year', 'tax_year']) }).nullable(),
    balances: z.array(balance),
    paidThisYear: z.array(z.object({ currency, amountMinor: minor, runCount: nonneg, lateCount: nonneg })),
    nextPay: z.object({ scheduledPayOn: date, cutoffAt: instant, amountMinor: minor.nullable(), currency: currency.nullable(), methodHint: z.string().nullable(), status: z.enum(['scheduled', 'processing', 'waiting_for_method']) }).nullable(),
    currentCycle: cycleView.nullable(),
    hoursThisCycleSeconds: nonneg,
    series: z.array(z.object({ cycleId: uuid, scheduledPayOn: date, currency, paidMinor: minor, pendingMinor: minor, heldMinor: minor })),
    action: actionStrip,
    holds: z.array(holdView),
    openDisputes: z.object({ count: nonneg, top: z.object({ disputeId: uuid, ref: z.string(), category: z.string() }).nullable() }),
    recentStatements: z.array(statementSummarySchema),
    lateIncidents: z.object({ count: nonneg, credited: nonneg }),
    method: methodView.nullable(),
    taxProfile: taxProfileView.nullable(),
  }),
});

export const GetPayTile = queryDescriptor({
  name: 'pay.GetPayTile',
  input: z.object({}),
  output: z.object({ pendingMinor: minor.nullable(), currency: currency.nullable(), nextPayOn: date.nullable(), actionNeeded: z.boolean() }),
});

export const ListStatements = queryDescriptor({
  name: 'pay.ListStatements',
  input: z.object({ year: int.min(2026).max(2100).optional(), limit: int.min(1).max(200).default(50) }),
  output: z.array(statementSummarySchema),
});

export const statementLineViewSchema = z.object({
  lineNo: nonneg,
  payLineId: uuid,
  presentationGroup: z.string(),
  engagementId: uuid.nullable(),
  briefId: uuid.nullable(),
  workDateOn: date,
  lineType: lineTypeSchema,
  status: z.enum(['paid', 'held', 'released', 'carried_forward', 'pending']),
  direction: z.enum(['credit', 'debit']),
  amountMinor: minor,
  loggedSeconds: nonneg.nullable(),
  paidSeconds: nonneg.nullable(),
  capSeconds: nonneg.nullable(),
  estimateMinSeconds: nonneg.nullable(),
  estimateMaxSeconds: nonneg.nullable(),
  rateMinor: minor.nullable(),
  rateUnit: z.string().nullable(),
  explanationCode: z.string().nullable(),
  holdId: uuid.nullable(),
  relatedStatementId: uuid.nullable(),
  adjustmentReasonCode: z.string().nullable(),
  revision: nonneg,
});

export const GetStatement = queryDescriptor({
  name: 'pay.GetStatement',
  input: z.object({ statementId: uuid.optional(), cycleId: uuid.optional(), practitionerId: uuid.optional() }),
  output: z.object({
    mode: z.enum(['published', 'open', 'none']),
    statement: statementSummarySchema
      .extend({ documentSha256: sha, payoutDisplayHint: z.string().nullable(), contractingEntity: z.object({ legalName: z.string(), registeredAddress: z.string(), statementLegalTextKey: z.string() }), rateMethodVersionNo: int, taxFormType: z.string().nullable(), taxValidUntilOn: date.nullable(), fx: z.object({ base: currency, quote: currency, rate: z.string(), source: z.string(), fetchedAt: instant }).nullable(), documents: z.array(z.object({ format: z.enum(['pdf', 'csv']), rendererVersion: z.string() })), paidAt: instant.nullable(), providerTransferRef: z.string().nullable(), wasLate: z.boolean() })
      .nullable(),
    cycle: cycleView.nullable(),
    lines: z.array(statementLineViewSchema),
    rules: z.array(z.string()),
    previousCycleId: uuid.nullable(),
    nextCycleId: uuid.nullable(),
  }),
});

const disputeSummary = z.object({
  disputeId: uuid,
  ref: z.string(),
  category: z.enum(['time_wrong', 'rate_wrong', 'work_missing', 'held_amount', 'other']),
  status: z.enum(['received', 'with_finance', 'needs_input', 'resolved', 'in_second_review', 'escalated', 'withdrawn']),
  outcome: z.enum(['paid_in_full', 'paid_in_part', 'no_change']).nullable(),
  amountInQuestionMinor: minor.nullable(),
  expectedAmountMinor: minor.nullable(),
  currency,
  createdAt: instant,
  acknowledgeByAt: instant.nullable(),
  decideByOn: date.nullable(),
  statementRef: z.string().nullable(),
  lineCount: nonneg,
  firstLineType: lineTypeSchema.nullable(),
  ownerRole: z.string().nullable(),
  practitionerId: uuid,
  openedByKind: z.enum(['practitioner', 'staff']),
  decisionLevel: z.number().int().min(0).max(3),
});
export type DisputeSummary = z.infer<typeof disputeSummary>;

export const ListPayDisputes = queryDescriptor({
  name: 'pay.ListPayDisputes',
  input: z.object({ tab: z.enum(['open', 'resolved']).default('open') }),
  output: z.array(disputeSummary),
});

export const GetPayDispute = queryDescriptor({
  name: 'pay.GetPayDispute',
  input: z.object({ disputeId: uuid }),
  output: z.object({
    dispute: disputeSummary.extend({ secondReviewWindowEndsAt: instant.nullable(), decidedAt: instant.nullable(), decisionDrId: uuid.nullable(), appealId: uuid.nullable(), assignedTo: uuid.nullable(), decidedBy: uuid.nullable() }),
    lines: z.array(statementLineViewSchema),
    messages: z.array(z.object({ messageId: uuid, authorKind: z.enum(['practitioner', 'staff', 'system']), kind: z.enum(['message', 'information_request', 'decision_notice']), body: z.string().nullable(), recordedAt: instant, attachmentCount: nonneg })),
    hold: z.object({ holdId: uuid, amountMinor: minor, currency, since: instant.nullable() }).nullable(),
    otherScheduled: z.object({ amountMinor: minor, currency, payOn: date }).nullable(),
    adjustments: z.array(z.object({ amountMinor: minor, currency, reasonCode: z.string(), statementRef: z.string().nullable() })),
    canAddInformation: z.boolean(),
    canWithdraw: z.boolean(),
    canRequestSecondReview: z.boolean(),
  }),
});

export const GetPaySetup = queryDescriptor({
  name: 'pay.GetPaySetup',
  input: z.object({ countryCode: z.string().length(2).optional() }),
  output: z.object({
    payee: z.object({ payeeId: uuid, countryCode: z.string(), contractCurrency: currency, status: z.enum(['active', 'closure_pending', 'closed']) }).nullable(),
    countryCode: z.string().nullable(),
    rails: z.array(railViewSchema),
    methods: z.array(methodView),
    taxProfile: taxProfileView.nullable(),
    taxFormNeeded: z.object({ formType: z.enum(['w9', 'w8ben']), collectedVia: z.enum(['stripe_connect', 'in_app']) }).nullable(),
    readiness: z.object({ ready: z.boolean(), missing: z.array(z.enum(['payee', 'payout_method', 'tax_form'])) }),
    nextPayOn: date.nullable(),
    owedMinor: minor,
    methodChangeHoldHours: nonneg.nullable(),
  }),
});

export const ListRailsForCountry = queryDescriptor({
  name: 'pay.ListRailsForCountry',
  input: z.object({ countryCode: z.string().regex(/^[A-Z]{2}$/).optional() }),
  output: z.array(railViewSchema),
});

export const ListPayeesOnRail = queryDescriptor({
  name: 'pay.ListPayeesOnRail',
  input: z.object({ payRailId: uuid }),
  output: z.object({ practitionerIds: z.array(uuid) }),
});

export const GetPayeeReadiness = queryDescriptor({
  name: 'pay.GetPayeeReadiness',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ ready: z.boolean(), missing: z.array(z.enum(['payee', 'payout_method', 'tax_form'])) }),
});

export const lateIncidentViewSchema = z.object({
  incidentId: uuid,
  subjectType: z.enum(['pay_run_item', 'hold_release']),
  scheduledPayOn: date,
  paidOn: date.nullable(),
  businessDaysLate: nonneg,
  affectedAmountMinor: minor,
  currency,
  cause: z.enum(['our_processing', 'funding_shortfall', 'provider_outage', 'rail_delay', 'practitioner_details', 'fraud_hold_with_finding', 'released_hold']),
  compensable: z.boolean(),
  status: z.enum(['open', 'credited', 'not_compensable']),
  accruedCreditMinor: minor,
  creditMinor: minor.nullable(),
  statementRef: z.string().nullable(),
  statementCycleId: uuid.nullable(),
  practitionerId: uuid,
});

export const GetLateCompensationLog = queryDescriptor({
  name: 'pay.GetLateCompensationLog',
  input: z.object({}),
  output: z.object({
    incidents: z.array(lateIncidentViewSchema),
    rule: z.object({ formulaVersion: z.literal('lc_v1'), bpsPerBusinessDay: nonneg.nullable(), minimumMinor: minor.nullable(), capBps: nonneg.nullable(), appliesToReleasedHolds: z.boolean().nullable() }),
  }),
});

export const GetWorkLogPayAnnotations = queryDescriptor({
  name: 'pay.GetWorkLogPayAnnotations',
  input: z.object({ sessionIds: z.array(uuid).max(500) }),
  output: z.array(z.object({ sessionId: uuid, payLineId: uuid, lineType: lineTypeSchema, paidSeconds: nonneg.nullable(), capSeconds: nonneg.nullable(), status: lineStatusSchema, amountMinor: minor, currency, statementRef: z.string().nullable() })),
});

export const GetBriefPayStatus = queryDescriptor({
  name: 'pay.GetBriefPayStatus',
  input: z.object({ briefId: uuid }),
  output: z.array(z.object({ payLineId: uuid, lineType: lineTypeSchema, revision: nonneg, status: lineStatusSchema.nullable(), isAccepted: z.boolean(), paidSeconds: nonneg.nullable(), amountMinor: minor, currency, statementRef: z.string().nullable() })),
});

export const ListAnnualTaxDocuments = queryDescriptor({
  name: 'pay.ListAnnualTaxDocuments',
  input: z.object({}),
  output: z.array(z.object({ taxDocumentId: uuid, taxYear: int, form: z.enum(['1099_nec', 'annual_pay_summary']), issuedAt: instant, fileId: uuid, correctsId: uuid.nullable() })),
});

// ---------------------------------------------------------------------------------------------------------------
// Module-to-module queries (system callers) and public data
// ---------------------------------------------------------------------------------------------------------------

/**
 * `GetRateCard` (13, 14, 16 in-process): the published card for a **pay subject**, narrowed by field, level,
 * location group and unit. `paySubject` is the only required input and there is deliberately no default: a card is
 * found by what the work is, never by a card id (a caller holding a `rateCardId` already has the card, and asking
 * by id would skip the effective-from window and the field/level fallback). A caller that wants a priced figure for
 * one practitioner — the lock honoured, the premium applied — wants `GetBriefRateQuote` instead.
 */
export const GetRateCard = queryDescriptor({
  name: 'pay.GetRateCard',
  input: z.object({ paySubject: paySubjectSchema, fieldId: uuid.nullable().default(null), level: levelSchema.nullable().default(null), payLocationGroup: z.string().nullable().default(null), at: instant.optional(), rateUnit: rateUnitSchema.optional() }),
  output: rateCard.nullable(),
});

export const GetBriefRateQuote = queryDescriptor({
  name: 'pay.GetBriefRateQuote',
  input: z.object({ practitionerId: uuid, paySubject: paySubjectSchema, fieldId: uuid.nullable().default(null), placementId: uuid.nullable().default(null), level: levelSchema.nullable().optional(), at: instant.optional() }),
  output: z.object({ rateQuoteId: uuid, rateCardId: uuid, rateMethodVersionId: uuid, versionNo: int, rateMinor: minor, rateUnit: rateUnitSchema, currency, estimateMinSeconds: nonneg.nullable(), estimateMaxSeconds: nonneg.nullable(), capSeconds: nonneg.nullable(), rateSource: z.enum(['placement_locked', 'rate_card']), level: levelSchema.nullable() }),
  errors: ['PAY.RATE_CARD_MISSING', 'PAY.METHOD_NOT_PUBLISHED'],
});

const windDownInputs = z.object({
  noticeDaysRequired: nonneg,
  noticeDaysGiven: nonneg,
  shortfallDays: nonneg,
  hoursReductionBps: z.number().int().min(1).max(10000).nullable(),
  expectedHoursRule: z.enum(['offer_hours', 'trailing_4_week_average', 'higher_of']),
  expectedHoursRuleVersion: int,
  offerSecondsPerWeek: nonneg,
  trailingSecondsPerWeek: nonneg,
  expectedSecondsPerWeek: nonneg,
  shortfallExpectedSeconds: minor,
  hourlyRateMinor: minor,
  lockedRateUnit: rateUnitSchema,
  panelSize: nonneg.nullable(),
});

export const CalculateWindDown = queryDescriptor({
  name: 'pay.CalculateWindDown',
  input: z.discriminatedUnion('mode', [
    z.object({ mode: z.literal('notice'), placementId: uuid, noticeOn: date, endOn: date, hoursReductionBps: z.number().int().min(1).max(10000).nullable().default(null), asOf: instant.optional() }),
    z.object({ mode: z.literal('example'), placementId: uuid.optional(), noticeDaysRequired: nonneg, noticeDaysGiven: nonneg, offerSecondsPerWeek: nonneg, rateMinor: minor, rateUnit: rateUnitSchema, currency, estimateMinSeconds: nonneg.nullable().default(null), estimateMaxSeconds: nonneg.nullable().default(null) }),
    z.object({ mode: z.literal('projection'), panelSize: z.number().int().min(1).max(100000), expectedSecondsPerWeek: nonneg, plannedRateMinor: minor, rateUnit: rateUnitSchema, currency, shortfallDays: nonneg, estimateMinSeconds: nonneg.nullable().default(null), estimateMaxSeconds: nonneg.nullable().default(null) }),
  ]),
  output: z.object({ mode: z.enum(['notice', 'example', 'projection']), formulaVersion: z.literal('wd_v1'), amountMinor: minor, totalMinor: minor, currency, isEstimate: z.boolean(), inputs: windDownInputs, asOf: instant, calculationSha256: sha }),
  errors: ['PAY.DEPENDENCY', 'PAY.VALIDATION'],
});

export const GetPayOwed = queryDescriptor({
  name: 'pay.GetPayOwed',
  input: z.object({ practitionerId: uuid }),
  output: z.object({
    owed: z.array(balance.extend({ owedMinor: minor })),
    anyOwed: z.boolean(),
    openDisputes: nonneg,
    activeHolds: z.array(z.object({ holdId: uuid, amountMinor: minor, currency, basisType: z.string(), basisId: uuid, slaClockId: uuid.nullable() })),
    nextPayOn: date.nullable(),
  }),
});

export const ListBillableCost = queryDescriptor({
  name: 'pay.ListBillableCost',
  input: z.object({ labOrgId: uuid.optional(), projectId: uuid.optional(), from: date, to: date }),
  output: z.array(z.object({ projectId: uuid.nullable(), labOrgId: uuid.nullable(), lineType: lineTypeSchema, billableClass: z.enum(['billable', 'non_billable', 'billed_at_cost', 'absorbed']), periodKey: z.string(), currency, amountMinor: minor, lineCount: nonneg })),
});

/**
 * `GetReferenceFxRate` (13, 14 in-process; M-10): the day's ECB reference rate, or null when none is stored.
 * `rate` is a **decimal string** — units of `quote` per one unit of `base`, e.g. `"1.1823"` — not minor units, not
 * parts per million, and not a number: it is a string so no consumer loses precision parsing it (00 §7.3).
 */
export const GetReferenceFxRate = queryDescriptor({
  name: 'pay.GetReferenceFxRate',
  input: z.object({ base: currency, quote: currency }),
  output: z.object({ base: currency, quote: currency, rate: z.string(), fetchedAt: instant, source: z.literal('ecb_reference') }).nullable(),
});

export const GetPublicPaySheet = queryDescriptor({
  name: 'pay.GetPublicPaySheet',
  input: z.object({}),
  output: z.object({
    method: z
      .object({ rateMethodVersionId: uuid, versionNo: int, effectiveFromAt: instant, locationPolicy: z.enum(['parity', 'location_table']), overrunCapKind: z.enum(['multiple_of_estimate_max', 'fixed_per_subject']), overrunCapMultipleBps: int.nullable(), protectedPremiumBps: nonneg, changelog: z.string().nullable(), cards: z.array(rateCard) })
      .nullable(),
    schedule: z.object({ cadence: z.string().nullable(), cutoffWeekday: int.nullable(), cutoffTimeUtc: z.string().nullable(), payDayOffsetBusinessDays: int.nullable(), referenceTimeZone: timeZone.nullable(), methodChangeHoldHours: int.nullable(), upcoming: z.array(cycleView) }),
    rails: z.array(railViewSchema),
  }),
});

export const ExportPractitionerData = queryDescriptor({
  name: 'pay.ExportPractitionerData',
  input: z.object({ practitionerId: uuid }),
  output: z.object({ parts: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))) }),
});

// ---------------------------------------------------------------------------------------------------------------
// Staff queries (ops console A-16 to A-20)
// ---------------------------------------------------------------------------------------------------------------

const runSummary = z.object({
  payRunId: uuid,
  kind: z.enum(['scheduled', 'ad_hoc']),
  adHocPurpose: z.string().nullable(),
  cycleId: uuid.nullable(),
  scheduledPayOn: date,
  status: z.enum(['draft', 'ready', 'approved', 'sending', 'sent', 'partially_failed', 'late', 'settled']),
  practitionerCount: nonneg,
  totals: z.array(z.object({ currency, amountMinor: minor })),
  failures: nonneg,
  lateLines: nonneg,
  wasLate: z.boolean(),
  readyBy: uuid.nullable(),
  approvedBy: uuid.nullable(),
  approvedAt: instant.nullable(),
  openBlocking: nonneg,
  openWarnings: nonneg,
});
export type RunSummary = z.infer<typeof runSummary>;

export const ListPayRuns = queryDescriptor({
  name: 'pay.ListPayRuns',
  input: z.object({ limit: int.min(1).max(200).default(30) }),
  output: z.object({
    schedule: z.object({ cadence: z.string().nullable(), cutoffWeekday: int.nullable(), cutoffTimeUtc: z.string().nullable(), payDayOffsetBusinessDays: int.nullable(), upcoming: z.array(cycleView) }),
    runs: z.array(runSummary),
    onTime: z.object({ runs: nonneg, lateRuns: nonneg, lateCredits: z.array(z.object({ currency, amountMinor: minor })), openFailures: nonneg }),
    nextRunChecks: z.record(z.string(), z.unknown()).nullable(),
    reconciliation: z.object({ open: nonneg, blocking: nonneg }),
    payoutsEnabled: z.boolean(),
  }),
});

export const GetPayRun = queryDescriptor({
  name: 'pay.GetPayRun',
  input: z.object({ payRunId: uuid }),
  output: z.object({
    run: runSummary.extend({ sendNotBeforeAt: instant, inputsSha256: sha.nullable(), readyAt: instant.nullable(), approvalDrId: uuid.nullable(), checks: z.record(z.string(), z.unknown()), funding: z.array(z.record(z.string(), z.unknown())), sentAt: instant.nullable(), settledAt: instant.nullable() }),
    lineTypeSummary: z.array(z.object({ lineType: lineTypeSchema, currency, count: nonneg, amountMinor: minor })),
    items: z.array(z.object({ payRunItemId: uuid, practitionerId: uuid, practitionerRef: z.string(), countryCode: z.string().nullable(), rail: z.string().nullable(), currency, creditMinor: minor, debitMinor: minor, netMinor: minor, lineCount: nonneg, status: z.string(), exclusionReason: z.string().nullable(), attemptStatus: z.string().nullable(), attemptNo: nonneg.nullable(), failureClass: z.string().nullable() })),
    exceptions: z.array(z.object({ exceptionId: uuid, type: z.string(), severity: z.enum(['blocking', 'warning']), status: z.enum(['open', 'resolved']), resolution: z.string().nullable(), payRunItemId: uuid.nullable(), payLineId: uuid.nullable(), note: z.string().nullable(), resolvedBy: uuid.nullable() })),
    statementsPublished: nonneg,
  }),
});

const ledgerLine = z.object({
  payLineId: uuid,
  workDateOn: date,
  engagementId: uuid.nullable(),
  lineType: lineTypeSchema,
  sourceType: z.string(),
  sourceId: uuid,
  revision: nonneg,
  direction: z.enum(['credit', 'debit']),
  amountMinor: minor,
  currency,
  status: lineStatusSchema.nullable(),
  payRunId: uuid.nullable(),
  holdId: uuid.nullable(),
  decisionRecordId: uuid.nullable(),
  loggedSeconds: nonneg.nullable(),
  paidSeconds: nonneg.nullable(),
  capSeconds: nonneg.nullable(),
  estimateMaxSeconds: nonneg.nullable(),
  events: z.array(z.object({ seq: nonneg, eventType: lineStatusSchema, occurredAt: instant })),
});

export const GetPractitionerPayLedger = queryDescriptor({
  name: 'pay.GetPractitionerPayLedger',
  input: z.object({ practitionerId: uuid }),
  output: z.object({
    practitionerId: uuid,
    masked: z.boolean(),
    payee: z.object({ countryCode: z.string(), contractCurrency: currency, status: z.enum(['active', 'closure_pending', 'closed']), closureRequestedAt: instant.nullable() }).nullable(),
    balances: z.array(balance),
    paidToDate: z.array(z.object({ currency, amountMinor: minor })),
    oldestHoldActivatedAt: instant.nullable(),
    lines: z.array(ledgerLine),
    holds: z.array(holdView.extend({ reasonCode: z.string(), proposedDrId: uuid, approvedDrId: uuid.nullable(), slaClockId: uuid.nullable() })),
    methods: z.array(methodView),
    adjustments: z.array(z.object({ adjustmentId: uuid, direction: z.enum(['credit', 'debit']), amountMinor: minor, currency, reasonCode: z.string(), decisionRecordId: uuid, recordedAt: instant })),
    workLogCrossCheck: z.array(z.object({ sourceId: uuid, loggedSeconds: nonneg.nullable(), paidSeconds: nonneg.nullable(), capSeconds: nonneg.nullable(), estimateMaxSeconds: nonneg.nullable() })),
  }),
});

export const GetJournal = queryDescriptor({
  name: 'pay.GetJournal',
  input: z.object({ practitionerId: uuid.optional(), periodKey: z.string().regex(/^\d{4}-\d{2}$/).optional(), limit: int.min(1).max(500).default(100) }),
  output: z.object({
    entries: z.array(z.object({ journalEntryId: uuid, entryType: z.string(), effectiveAt: instant, periodKey: z.string(), descriptionCode: z.string(), sourceType: z.string(), reversesEntryId: uuid.nullable(), reversed: z.boolean(), postings: z.array(z.object({ lineNo: nonneg, code: z.string(), name: z.string(), direction: z.enum(['debit', 'credit']), amountMinor: minor, currency, practitionerId: uuid.nullable() })) })),
    trialBalance: z.array(z.object({ code: z.string(), name: z.string(), currency, debitMinor: minor, creditMinor: minor })),
    periods: z.array(z.object({ periodKey: z.string(), status: z.enum(['open', 'closing', 'closed']) })),
  }),
});

export const GetReconciliationStatus = queryDescriptor({
  name: 'pay.GetReconciliationStatus',
  input: z.object({}),
  output: z.object({
    latestRuns: z.array(z.object({ reconciliationRunId: uuid, kind: z.string(), providerAccountId: uuid.nullable(), status: z.string(), windowEndAt: instant, finishedAt: instant.nullable(), matched: nonneg, exceptions: nonneg })),
    openExceptions: z.array(z.object({ exceptionId: uuid, type: z.string(), severity: z.enum(['blocking', 'warning']), status: z.string(), providerAccountId: uuid.nullable(), practitionerId: uuid.nullable(), expectedMinor: z.string().nullable(), actualMinor: z.string().nullable(), currency: currency.nullable(), firstSeenAt: instant, lastSeenAt: instant })),
    counts: z.object({ open: nonneg, blocking: nonneg }),
    periods: z.array(z.object({ periodKey: z.string(), status: z.enum(['open', 'closing', 'closed']) })),
  }),
});

export const ListDisputesAndHolds = queryDescriptor({
  name: 'pay.ListDisputesAndHolds',
  input: z.object({ tab: z.enum(['disputes', 'holds']).default('disputes'), status: z.enum(['open', 'all']).default('open') }),
  output: z.object({
    disputes: z.array(disputeSummary),
    holds: z.array(holdView.extend({ practitionerId: uuid, reasonCode: z.string(), createdAt: instant, proposedBy: uuid, approvedBy: uuid.nullable(), slaClockId: uuid.nullable(), resolution: z.string().nullable() })),
    counts: z.object({ openDisputes: nonneg, activeHolds: nonneg, proposedHolds: nonneg }),
  }),
});

export const GetRateTables = queryDescriptor({
  name: 'pay.GetRateTables',
  input: z.object({}),
  output: z.object({
    methods: z.array(z.object({
      rateMethodId: uuid,
      key: z.string(),
      name: z.string(),
      currentVersionId: uuid.nullable(),
      versions: z.array(z.object({ rateMethodVersionId: uuid, versionNo: int, status: z.enum(['draft', 'in_review', 'published', 'superseded']), effectiveFromAt: instant.nullable(), publishedAt: instant.nullable(), locationPolicy: z.string(), overrunCapKind: z.string(), overrunCapMultipleBps: int.nullable(), protectedPremiumBps: nonneg, unitOverrunRule: z.string(), changelog: z.string().nullable(), contentSha256: sha.nullable(), createdBy: uuid.nullable(), cards: z.array(rateCard.omit({ rateMethodId: true, versionNo: true, overrunCapKind: true, overrunCapMultipleBps: true, protectedPremiumBps: true })) })),
    })),
    rails: z.array(railViewSchema),
  }),
});
