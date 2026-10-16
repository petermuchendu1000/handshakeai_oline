/**
 * Typed query descriptors for module 26 (26 §5.2), hand-written beside the generated name list in `queries.ts`
 * (the generator never overwrites this file). Other modules and the web app call Platform's queries through
 * these (`ctx.query(ComputeDueAt, ctx.tx, input)`); Platform registers the implementations in
 * `modules/platform/src/queries/`.
 */
import { civilDateSchema, instantSchema, queryDescriptor, timeZoneOrUtcSchema } from '@pantheons/kernel';
import { z } from 'zod';

const uuid = z.uuid();
const instant = instantSchema;

/**
 * A time zone in a query **output** coerces to UTC rather than refusing (`timeZoneOrUtcSchema`), which is the
 * opposite of the rule a chosen input gets. Checked against the registry before deciding: `executeQuery`
 * (`packages/kernel/src/query.ts`) runs `descriptor.output.safeParse(result.value)` and returns `output.data`,
 * so a transform in an output is not cosmetic — the reader is handed the coerced value and no renderer can be
 * passed a zone `Intl.DateTimeFormat` throws on. A refusal there becomes `outputInvalid`, which fails the whole
 * query for a reader that did not write the row and cannot fix it, over one stored string that only decides how
 * a date reads. Inputs are where a zone is refused; the owning module does that at the write.
 */
const timeZone = timeZoneOrUtcSchema;

export const CLOCK_UNITS = ['business_days', 'business_hours', 'hours', 'calendar_days', 'same_day'] as const;
export const CLOCK_STATUSES = ['running', 'paused', 'breached', 'stopped'] as const;
export const SERVICE_COMPONENTS = [
  'sign_in',
  'workspace',
  'work_log',
  'pay_pages',
  'notifications',
  'pay_runs',
  'client_portal',
  'deliveries_api',
  'data_downloads',
  'public_site',
] as const;
export type ServiceComponent = (typeof SERVICE_COMPONENTS)[number];

/** The scopes an active legal hold can cover (26 §5.2 `IsUnderLegalHold`). */
export const LEGAL_HOLD_SCOPES = ['practitioner', 'lab_org', 'project', 'object', 'category'] as const;

// ---------------------------------------------------------------------------------------------------------
// Reference data and business calendars (26 §1.1, §4.5 step 2)
// ---------------------------------------------------------------------------------------------------------

const businessCalendar = z.object({
  calendarId: uuid,
  code: z.string(),
  name: z.string(),
  timeZone,
  weekendIsodows: z.array(z.number().int().min(1).max(7)),
  businessHoursStart: z.string(),
  businessHoursEnd: z.string(),
  status: z.enum(['active', 'retired']),
});

/** `GetReferenceData` (26 §5.2): countries, currencies with minor units, languages, calendars. Public. */
export const GetReferenceData = queryDescriptor({
  name: 'platform.GetReferenceData',
  input: z.object({ include: z.array(z.enum(['countries', 'currencies', 'languages', 'calendars'])).optional() }),
  output: z.object({
    countries: z.array(z.object({ code: z.string(), name: z.string(), regionGroup: z.string().nullable(), defaultCalendarCode: z.string().nullable() })),
    currencies: z.array(z.object({ code: z.string(), name: z.string(), minorUnits: z.number().int() })),
    languages: z.array(z.object({ code: z.string(), name: z.string(), nativeName: z.string(), isUiLocale: z.boolean() })),
    calendars: z.array(businessCalendar),
  }),
});

/**
 * `ComputeDueAt` (26 §5.2, pure): the due instant for (calendar, start, amount, unit) by the same
 * holiday-aware arithmetic every clock uses. This is the reader 17 Pay and every other module needs for
 * business-day deadlines, so no module computes business days itself.
 */
export const ComputeDueAt = queryDescriptor({
  name: 'platform.ComputeDueAt',
  input: z.object({
    calendarCode: z.string().min(2),
    from: instant,
    amount: z.number().int().min(0).max(3650),
    unit: z.enum(CLOCK_UNITS),
  }),
  output: z.object({ dueAt: instant, calendarCode: z.string(), calendarId: uuid, timeZone }),
  errors: ['PLATFORM.CALENDAR_INCOMPLETE'],
});

/** `BusinessDaysBetween` *(added in build)*: whole business days between two instants in the calendar's zone. */
export const BusinessDaysBetween = queryDescriptor({
  name: 'platform.BusinessDaysBetween',
  input: z.object({ calendarCode: z.string().min(2), from: instant, to: instant }),
  output: z.object({ businessDays: z.number().int() }),
  errors: ['PLATFORM.CALENDAR_INCOMPLETE'],
});

/**
 * `PreviewDueAt(clock_code, at, jurisdiction?)` (26 §5.2, pure; 35 R-137, R-070): the due instant a clock of
 * that code would get if it started at `at`. No writes, so a page can promise a date before a clock exists.
 */
export const PreviewDueAt = queryDescriptor({
  name: 'platform.PreviewDueAt',
  input: z.object({ clockCode: z.string().regex(/^SLA-[A-Z0-9-]+$/), at: instant.optional(), jurisdiction: z.string().length(2).optional() }),
  output: z.object({
    clockCode: z.string(),
    dueAt: instant,
    targetValue: z.number().int(),
    targetUnit: z.enum(CLOCK_UNITS),
    calendarCode: z.string(),
    timeZone,
  }),
  errors: ['PLATFORM.DEFINITION_MISSING', 'PLATFORM.PARAMETER_MISSING', 'PLATFORM.CALENDAR_INCOMPLETE'],
});

// ---------------------------------------------------------------------------------------------------------
// SLA definitions and clocks (26 §3.7, §3.8, §4.5)
// ---------------------------------------------------------------------------------------------------------

/** `GetSlaDefinition` (26 §5.2): the active definition's public fields for "how this clock works" copy. */
export const GetSlaDefinition = queryDescriptor({
  name: 'platform.GetSlaDefinition',
  input: z.object({ clockCode: z.string().regex(/^SLA-[A-Z0-9-]+$/) }),
  output: z.object({
    clockCode: z.string(),
    versionNo: z.number().int(),
    status: z.enum(['draft', 'active', 'superseded']),
    name: z.string(),
    startsOn: z.string(),
    stopsOn: z.string(),
    unit: z.enum(CLOCK_UNITS),
    targetParameterKey: z.string(),
    atRiskFractionBps: z.number().int(),
    allowedPauseReasons: z.array(z.string()),
    allowedExtensionReasons: z.array(z.string()),
    commitmentIds: z.array(z.string()),
    ownerModule: z.string(),
    practitionerPageId: z.string().nullable(),
    ledgerMetricKey: z.string().nullable(),
    signoffRef: z.string().nullable(),
  }).nullable(),
});

/** `ListSlaDefinitions` *(added in build)*: the catalogue for A-27 and the clock-health tile. */
export const ListSlaDefinitions = queryDescriptor({
  name: 'platform.ListSlaDefinitions',
  input: z.object({ status: z.enum(['draft', 'active', 'superseded']).optional() }),
  output: z.array(z.object({
    definitionId: uuid,
    clockCode: z.string(),
    versionNo: z.number().int(),
    status: z.enum(['draft', 'active', 'superseded']),
    name: z.string(),
    unit: z.enum(CLOCK_UNITS),
    targetParameterKey: z.string(),
    commitmentIds: z.array(z.string()),
    ownerModule: z.string(),
    signoffRef: z.string().nullable(),
  })),
});

const clock = z.object({
  clockId: uuid,
  clockCode: z.string(),
  ownerModule: z.string(),
  subjectType: z.string(),
  subjectId: uuid,
  status: z.enum(CLOCK_STATUSES),
  targetValue: z.number().int(),
  targetUnit: z.enum(CLOCK_UNITS),
  startedAt: instant,
  dueAt: instant,
  pausedAt: instant.nullable(),
  pausedReason: z.string().nullable(),
  isAtRisk: z.boolean(),
  breachedAt: instant.nullable(),
  stoppedAt: instant.nullable(),
  outcome: z.enum(['met', 'missed']).nullable(),
  stopReason: z.string().nullable(),
  breachExplanationCode: z.string().nullable(),
});

/** `GetClock` (26 §5.2). */
export const GetClock = queryDescriptor({
  name: 'platform.GetClock',
  input: z.object({ clockId: uuid }),
  output: clock.extend({
    history: z.array(z.object({ eventType: z.string(), reasonCode: z.string().nullable(), dueAtAfter: instant.nullable(), recordedAt: instant })),
  }).nullable(),
});

/** `ListClocksForSubject` (26 §5.2). */
export const ListClocksForSubject = queryDescriptor({
  name: 'platform.ListClocksForSubject',
  input: z.object({ subjectType: z.string().min(1), subjectId: uuid, clockCode: z.string().optional() }),
  output: z.array(clock),
});

/** `ListAtRiskClocks` (26 §5.2): A-01's at-risk and breached queue. */
export const ListAtRiskClocks = queryDescriptor({
  name: 'platform.ListAtRiskClocks',
  input: z.object({ ownerModule: z.string().optional(), limit: z.number().int().min(1).max(200).default(50) }),
  output: z.array(clock.extend({ labOrgId: uuid.nullable(), subjectPractitionerId: uuid.nullable(), commitmentIds: z.array(z.string()) })),
});

/** `IsUnderLegalHold(scope)` (26 §5.2, kernel read helper; 35 R-122). Never returns the matter reference. */
export const IsUnderLegalHold = queryDescriptor({
  name: 'platform.IsUnderLegalHold',
  input: z.object({ scopeType: z.enum(LEGAL_HOLD_SCOPES), scopeId: uuid.nullable().optional(), categoryCode: z.string().optional() }),
  output: z.object({ isHeld: z.boolean() }),
});

// ---------------------------------------------------------------------------------------------------------
// Audit (26 §4.6)
// ---------------------------------------------------------------------------------------------------------

const auditRow = z.object({
  id: uuid,
  recordedAt: instant,
  actorKind: z.enum(['anonymous', 'practitioner', 'lab_member', 'staff', 'api_key', 'system']),
  actorRole: z.string().nullable(),
  action: z.string(),
  objectType: z.string(),
  objectId: uuid.nullable(),
  purposeCode: z.string().nullable(),
  justificationRef: z.string().nullable(),
  result: z.enum(['success', 'denied']),
  denialCode: z.string().nullable(),
});

/** `GetAuditLog` (26 §5.2): paged tenant rows plus the aggregated practitioner lines (D-19). */
export const GetAuditLog = queryDescriptor({
  name: 'platform.GetAuditLog',
  input: z.object({
    labOrgId: uuid.optional(),
    from: instant.optional(),
    to: instant.optional(),
    actorKind: z.enum(['practitioner', 'lab_member', 'staff', 'api_key', 'system']).optional(),
    action: z.string().optional(),
    result: z.enum(['success', 'denied']).optional(),
    cursor: z.string().optional(),
    limit: z.number().int().min(1).max(200).default(50),
  }),
  output: z.object({
    rows: z.array(auditRow),
    aggregated: z.array(z.object({ dayOn: civilDateSchema, actorKind: z.string(), action: z.string(), eventCount: z.number().int() })),
    nextCursor: z.string().nullable(),
  }),
});

/** `GetAuditSummary` (26 §5.2): the L-19 summary strip for one month. */
export const GetAuditSummary = queryDescriptor({
  name: 'platform.GetAuditSummary',
  input: z.object({ labOrgId: uuid.optional(), from: instant.optional(), to: instant.optional() }),
  output: z.object({
    staffAccessByPurpose: z.array(z.object({ purposeCode: z.string(), eventCount: z.number().int() })),
    exportCount: z.number().int(),
    permissionChangeCount: z.number().int(),
    deniedCount: z.number().int(),
    asOf: instant,
  }),
});

/** `GetAuditTrail` (26 §5.2): one object's audit rows for the ops audit drawer and E-50. */
export const GetAuditTrail = queryDescriptor({
  name: 'platform.GetAuditTrail',
  input: z.object({ objectType: z.string().min(1), objectId: uuid, limit: z.number().int().min(1).max(200).default(50) }),
  output: z.array(auditRow),
});

/** `LookupErrorReference` (26 §5.2): what an `ERR-` code on a page refers to. Never a stack trace. */
export const LookupErrorReference = queryDescriptor({
  name: 'platform.LookupErrorReference',
  input: z.object({ code: z.string().regex(/^ERR-[0-9A-HJKMNP-TV-Z]{6}$/) }),
  output: z.object({
    code: z.string(),
    correlationId: uuid,
    errorCode: z.string(),
    httpStatus: z.number().int(),
    pageId: z.string().nullable(),
    component: z.string().nullable(),
    recordedAt: instant,
  }).nullable(),
});

// ---------------------------------------------------------------------------------------------------------
// Retention, receipts and legal holds (26 §4.7)
// ---------------------------------------------------------------------------------------------------------

/** `ListRetentionPolicies` (26 §5.2): published policies with their provisional flags. Public read. */
export const ListRetentionPolicies = queryDescriptor({
  name: 'platform.ListRetentionPolicies',
  input: z.object({ audience: z.enum(['practitioner', 'lab', 'staff']).default('practitioner') }),
  output: z.array(z.object({
    policyId: uuid,
    categoryCode: z.string(),
    versionNo: z.number().int(),
    practitionerLabel: z.string(),
    dataDescription: z.string(),
    purposeText: z.string(),
    retainDays: z.number().int().nullable(),
    triggerBasis: z.string(),
    legalBasis: z.string().nullable(),
    isProvisional: z.boolean(),
    effectiveFrom: instant.nullable(),
  })),
});

const deletionReceipt = z.object({
  receiptId: uuid,
  ref: z.string(),
  kind: z.string(),
  status: z.enum(['executed', 'held']),
  categoryCode: z.string().nullable(),
  rowCount: z.string(),
  objectCount: z.string(),
  scopeDigestSha256: z.string().nullable(),
  certificateFileId: uuid.nullable(),
  recordedAt: instant,
});

/** `ListDeletionReceipts` (26 §5.2): E-49, E-51, L-15 and L-20 read their own receipts. */
export const ListDeletionReceipts = queryDescriptor({
  name: 'platform.ListDeletionReceipts',
  input: z.object({ labOrgId: uuid.optional(), categoryCode: z.string().optional(), limit: z.number().int().min(1).max(200).default(50) }),
  output: z.array(deletionReceipt),
});

/** `GetDeletionReceipt` (26 §5.2). */
export const GetDeletionReceipt = queryDescriptor({
  name: 'platform.GetDeletionReceipt',
  input: z.object({ ref: z.string().regex(/^DEL-[0-9A-HJKMNP-TV-Z]{6}$/) }),
  output: deletionReceipt.nullable(),
});

// ---------------------------------------------------------------------------------------------------------
// Service status, incidents and maintenance (26 §4.12)
// ---------------------------------------------------------------------------------------------------------

const incident = z.object({
  incidentId: uuid,
  ref: z.string(),
  kind: z.enum(['service', 'pay_run', 'integrity', 'personal_data_breach']),
  title: z.string(),
  status: z.enum(['investigating', 'identified', 'monitoring', 'resolved']),
  impact: z.enum(['none', 'minor', 'major', 'critical']),
  affectedComponents: z.array(z.enum(SERVICE_COMPONENTS)),
  whatItMeans: z.string(),
  workLogCredit: z.boolean(),
  startedAt: instant,
  resolvedAt: instant.nullable(),
  updates: z.array(z.object({ status: z.string(), body: z.string(), recordedAt: instant })),
});

const maintenanceWindow = z.object({
  windowId: uuid,
  title: z.string(),
  status: z.enum(['scheduled', 'in_progress', 'overrunning', 'completed', 'cancelled']),
  startsAt: instant,
  endsAt: instant,
  expectedEndAt: instant,
  affectedComponents: z.array(z.enum(SERVICE_COMPONENTS)),
  affectedHosts: z.array(z.enum(['app', 'labs', 'ops', 'api'])),
  announceFrom: instant,
  deadlineShiftSeconds: z.number().int(),
});

/**
 * `GetServiceStatus(component?, lab_org_id?)` (26 §5.2; 35 R-137, R-070): open incidents by component, upcoming
 * and active maintenance. With `labOrgId`, whether an open incident affects that tenant — only for that
 * tenant's own members and staff.
 */
export const GetServiceStatus = queryDescriptor({
  name: 'platform.GetServiceStatus',
  input: z.object({ component: z.enum(SERVICE_COMPONENTS).optional(), labOrgId: uuid.optional() }),
  output: z.object({
    openIncidents: z.array(incident),
    activeMaintenance: z.array(maintenanceWindow),
    upcomingMaintenance: z.array(maintenanceWindow),
    /** Null unless the caller may see this tenant's state (26 §5.2 "tenant flag only for the tenant's own members and staff"). */
    affectsYourData: z.boolean().nullable(),
    asOf: instant,
  }),
});

/** `ListIncidents` *(added in build)*: S-12's recent history, public fields only. */
export const ListIncidents = queryDescriptor({
  name: 'platform.ListIncidents',
  input: z.object({ limit: z.number().int().min(1).max(50).default(10), includeResolved: z.boolean().default(true) }),
  output: z.array(incident),
});

/** `GetTenantSecurity` (26 §5.2, §4.13): the L-20 composite. The public subset carries no tenant data. */
export const GetTenantSecurity = queryDescriptor({
  name: 'platform.GetTenantSecurity',
  input: z.object({ labOrgId: uuid.optional() }),
  output: z.object({
    /** Null when the caller may only see the public subset (M-32, portal footer). */
    profile: z.object({
      labOrgId: uuid,
      dataRegion: z.string(),
      storageRegion: z.string(),
      lastSecurityReviewOn: civilDateSchema.nullable(),
      openFindingsCount: z.number().int(),
      incidentState: z.enum(['none', 'investigating', 'affected']),
      lastContentDeletedOn: civilDateSchema.nullable(),
    }).nullable(),
    assessments: z.array(z.object({ assessmentId: uuid, kind: z.string(), performedOn: civilDateSchema, performedBy: z.string(), status: z.enum(['planned', 'completed']) })),
    retentionPolicies: z.array(z.object({ categoryCode: z.string(), practitionerLabel: z.string(), retainDays: z.number().int().nullable(), isProvisional: z.boolean() })),
    deletionReceipts: z.array(deletionReceipt),
    signingKeys: z.array(z.object({ keyRef: z.string(), purpose: z.string(), status: z.string(), publicKey: z.string(), fingerprintSha256: z.string().nullable(), activatedAt: instant.nullable() })),
    openIncidentCount: z.number().int(),
    /** Breach-notice window for labs; null until C16's parameter is approved in 25 (never stated as live). */
    labBreachNoticeHours: z.number().int().nullable(),
    asOf: instant,
  }),
});

/** `ListSigningKeys` (26 §5.2; 35 R-079): public columns only. */
export const ListSigningKeys = queryDescriptor({
  name: 'platform.ListSigningKeys',
  input: z.object({ purpose: z.enum(['record', 'artifact']).optional() }),
  output: z.array(z.object({
    keyRef: z.string(),
    purpose: z.string(),
    publicKey: z.string(),
    fingerprintSha256: z.string().nullable(),
    status: z.enum(['active', 'retired', 'compromised']),
    activatedAt: instant.nullable(),
    retiredAt: instant.nullable(),
  })),
});

// ---------------------------------------------------------------------------------------------------------
// Jobs, outbox and health (26 §4.4, §5.2)
// ---------------------------------------------------------------------------------------------------------

/** `ListSchedules` (26 §5.2): A-29 Platform tab. */
export const ListSchedules = queryDescriptor({
  name: 'platform.ListSchedules',
  input: z.object({}),
  output: z.array(z.object({
    jobName: z.string(),
    cronExpression: z.string().nullable(),
    isEnabled: z.boolean(),
    environmentScope: z.string(),
    isCommitmentCritical: z.boolean(),
    graceSeconds: z.number().int(),
    heartbeatRef: z.string().nullable(),
    lastRunAt: instant.nullable(),
    lastRunStatus: z.string().nullable(),
    lockVersion: z.number().int(),
  })),
});

/** `ListJobRuns` (26 §5.2). */
export const ListJobRuns = queryDescriptor({
  name: 'platform.ListJobRuns',
  input: z.object({ jobName: z.string().optional(), status: z.string().optional(), limit: z.number().int().min(1).max(200).default(50) }),
  output: z.array(z.object({
    runId: uuid,
    jobName: z.string(),
    triggerKind: z.string(),
    status: z.string(),
    attempt: z.number().int(),
    startedAt: instant,
    finishedAt: instant.nullable(),
    durationMs: z.number().int().nullable(),
    errorCode: z.string().nullable(),
    errorRef: z.string().nullable(),
  })),
});

/** `ListDeadLetters` (26 §5.2): failing and dead consumer receipts. */
export const ListDeadLetters = queryDescriptor({
  name: 'platform.ListDeadLetters',
  input: z.object({ limit: z.number().int().min(1).max(200).default(50) }),
  output: z.array(z.object({
    receiptId: uuid,
    consumer: z.string(),
    eventId: uuid,
    status: z.enum(['failing', 'processed', 'dead', 'replay_requested']),
    attempts: z.number().int(),
    lastErrorCode: z.string().nullable(),
    firstFailedAt: instant.nullable(),
  })),
});

/** `GetOpsHealth` (26 §5.2; 35 R-147): the H3 inputs, for the A-01 platform tile and A-29. */
export const GetOpsHealth = queryDescriptor({
  name: 'platform.GetOpsHealth',
  input: z.object({}),
  output: z.object({
    relayLagSeconds: z.number().int(),
    pendingOutboxCount: z.number().int(),
    deadLetterCount: z.number().int(),
    failingConsumerCount: z.number().int(),
    criticalSchedules: z.array(z.object({ jobName: z.string(), isEnabled: z.boolean(), graceSeconds: z.number().int(), lastSucceededAt: instant.nullable(), withinGrace: z.boolean() })),
    slos: z.array(z.object({ sloId: z.string(), windowStart: instant, sliValue: z.string(), targetValue: z.string(), met: z.boolean() })),
    asOf: instant,
  }),
});

// ---------------------------------------------------------------------------------------------------------
// Search and analytics (26 §4.10, §4.11)
// ---------------------------------------------------------------------------------------------------------

/** `Search` (26 §5.2): runs under the caller's RLS, so visibility is database-enforced. */
export const Search = queryDescriptor({
  name: 'platform.Search',
  input: z.object({
    q: z.string().min(1).max(200),
    docType: z.string().optional(),
    limit: z.number().int().min(1).max(50).default(10),
  }),
  output: z.object({
    results: z.array(z.object({
      docType: z.string(),
      title: z.string(),
      urlPath: z.string(),
      snippet: z.string(),
      rank: z.number(),
    })),
    total: z.number().int(),
  }),
});

/** `SuggestForMissingRoute` (26 §5.2): the S-06 reason variant and three suggestions. */
export const SuggestForMissingRoute = queryDescriptor({
  name: 'platform.SuggestForMissingRoute',
  input: z.object({ path: z.string().min(1).max(2000), surface: z.enum(['marketing', 'app', 'labs', 'ops']).default('marketing') }),
  output: z.object({
    reason: z.enum(['unknown', 'retired_listing', 'moved', 'revoked_record', 'no_access']),
    suggestions: z.array(z.object({ title: z.string(), urlPath: z.string() })).max(3),
  }),
});

/** `GetAnalyticsConsent` (26 §5.2): the caller's own consent per surface. */
export const GetAnalyticsConsent = queryDescriptor({
  name: 'platform.GetAnalyticsConsent',
  input: z.object({ subjectSha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  output: z.array(z.object({
    surface: z.enum(['marketing', 'app', 'labs', 'ops']),
    state: z.enum(['granted', 'denied', 'withdrawn']),
    gpcSignal: z.boolean(),
    expiresAt: instant.nullable(),
    recordedAt: instant,
  })),
});

/** `ListChangeProposals` *(added in build)*: the pending two-person changes A-29 shows (26 §3.12, §4.8). */
export const ListChangeProposals = queryDescriptor({
  name: 'platform.ListChangeProposals',
  input: z.object({ status: z.enum(['pending', 'approved', 'rejected', 'withdrawn', 'expired']).optional() }),
  output: z.array(z.object({
    proposalId: uuid,
    targetKind: z.enum(['config_parameter', 'feature_flag', 'schedule']),
    targetKey: z.string(),
    proposedChange: z.unknown(),
    baseVersionNo: z.number().int().nullable(),
    status: z.enum(['pending', 'approved', 'rejected', 'withdrawn', 'expired']),
    reason: z.string(),
    proposedByUserId: uuid.nullable(),
    approvedByUserId: uuid.nullable(),
    expiresAt: instant.nullable(),
    recordedAt: instant,
  })),
});

/** `GetConfigParameter` (`getParameter`, 26 §5.2): a parameter's value and version effective at an instant. */
export const GetConfigParameter = queryDescriptor({
  name: 'platform.GetConfig',
  input: z.object({ key: z.string().min(3), at: instant.optional() }),
  output: z.object({
    key: z.string(),
    value: z.unknown(),
    valueType: z.string(),
    unit: z.string().nullable(),
    versionNo: z.number().int(),
    effectiveFrom: instant,
    isPublic: z.boolean(),
  }).nullable(),
  errors: ['PLATFORM.COMMITMENT_PARAMETER_IN_25'],
});

/** `ListConfigParameters` *(added in build)*: A-29's parameter table (staff `config:read`). */
export const ListConfigParameters = queryDescriptor({
  name: 'platform.ListConfigParameters',
  input: z.object({ ownerModule: z.string().optional() }),
  output: z.array(z.object({
    key: z.string(),
    ownerModule: z.string(),
    valueType: z.string(),
    unit: z.string().nullable(),
    description: z.string(),
    isPublic: z.boolean(),
    isConsequential: z.boolean(),
    requiresTwoPerson: z.boolean(),
    currentValue: z.unknown(),
    currentVersionNo: z.number().int().nullable(),
    effectiveFrom: instant.nullable(),
  })),
});

// ---------------------------------------------------------------------------------------------------------------
// Deploy guard (26 §4.4 item 10, §5.1 "DeployGuard (added, query endpoint)", §7 "CI token, query"; ADR-0032 item 3;
// 33 §5.4, §11.2)
// ---------------------------------------------------------------------------------------------------------------

/**
 * The freeze windows 33 §11.2 tabulates, one kind per row of that table. `ledger_publication` is the second half
 * of its Ledger row ("while a freeze runs, **and on publication day**", ADR-0032 item 3 "Ledger freeze and
 * publication"); it is a kind of its own because the two read from different places and end at different times.
 */
export const DEPLOY_GUARD_WINDOW_KINDS = ['pay_run', 'ledger_freeze', 'ledger_publication', 'maintenance', 'critical_incident'] as const;
export type DeployGuardWindowKind = (typeof DEPLOY_GUARD_WINDOW_KINDS)[number];

/**
 * One window the guard looked at. `blocking` is what `deploy-production.yml` counts
 * (`jq '[.windows[]? | select(.blocking == true)] | length'`), so a window is listed whether it blocks or not: an
 * announced maintenance window and an incident the deploy names are reported with `blocking: false` rather than
 * left out, because the deploy log is the only place the founder sees what the guard saw.
 *
 * `unavailable: true` marks a fact the guard could NOT read (a missing parameter, an owner query that is not
 * registered). Such a window is always `blocking`: a guard that cannot see a freeze must never report "clear".
 */
const deployGuardWindow = z.object({
  kind: z.enum(DEPLOY_GUARD_WINDOW_KINDS),
  blocking: z.boolean(),
  /** Names the window: `INC-ABC123`, `2026-Q3`, a pay-run id, a maintenance window id. */
  ref: z.string(),
  /** One line a human reads in the deploy log. Never a person, an amount or a tenant (26 §5.2 `ListIncidents`). */
  title: z.string(),
  /** Why it is (or is not) blocking, as a stable snake-case code the workflow can grep. */
  reason: z.string(),
  /** The window's end instant where it has one (33 §5.4 "Stop with the window and its end time"). */
  endsAt: instant.nullable(),
  /** The window's end day where the fact is a date, not an instant (a freeze's `due_on`, a pay day). */
  endsOn: civilDateSchema.nullable(),
  unavailable: z.boolean(),
});

/**
 * `DeployGuard` (26 §7 `platform.deploy_guard`, "CI token, query"): the blocking windows for a deploy.
 * `incident` is the `--query incident=INC-…` the deploy workflow passes when the deploy is the fix for an open
 * critical incident; it excuses that one incident and nothing else.
 */
export const DeployGuard = queryDescriptor({
  name: 'platform.DeployGuard',
  input: z.object({ incident: z.string().min(1).max(64).optional() }),
  output: z.object({
    windows: z.array(deployGuardWindow),
    blockingCount: z.number().int(),
    /** True when any fact could not be read; those windows block, and the deploy log says which (fail closed). */
    anyUnavailable: z.boolean(),
    asOf: instant,
  }),
});

export const platformDescriptors = {
  GetReferenceData,
  ComputeDueAt,
  BusinessDaysBetween,
  PreviewDueAt,
  GetSlaDefinition,
  ListSlaDefinitions,
  GetClock,
  ListClocksForSubject,
  ListAtRiskClocks,
  IsUnderLegalHold,
  GetAuditLog,
  GetAuditSummary,
  GetAuditTrail,
  LookupErrorReference,
  ListRetentionPolicies,
  ListDeletionReceipts,
  GetDeletionReceipt,
  GetServiceStatus,
  ListIncidents,
  GetTenantSecurity,
  ListSigningKeys,
  ListSchedules,
  ListJobRuns,
  ListDeadLetters,
  GetOpsHealth,
  Search,
  SuggestForMissingRoute,
  GetAnalyticsConsent,
  ListChangeProposals,
  GetConfigParameter,
  ListConfigParameters,
  DeployGuard,
} as const;
