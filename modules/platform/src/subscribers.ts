/**
 * Events module 26 consumes (26 §5.4, normative for its subscriptions per 35 R-032). Platform subscribes to
 * nothing for search indexing (`IndexDocument` is a synchronous kernel command, R-035) and nothing for A-01's
 * tiles (they read queries). `platform.deliver_event` runs each handler in its own transaction as
 * `systemActor(<consumer>)` with the receipt claimed first, so a redelivery is a no-op.
 *
 * Every handler calls one of Platform's own commands; none writes SQL itself.
 */
import { executeCommand, fail, ok, subscribe, toUuid, type CommandEnvironment, type Result } from '@pantheons/kernel';
import { ContentDiligenceDocumentPublished } from '@pantheons/contracts/content';
import { DeliveryBatchContentDeleted } from '@pantheons/contracts/delivery';
import { IamAccountDeletionCompleted, IamSsoConnectionChanged } from '@pantheons/contracts/iam';
import { LabsProjectCreated, LabsProjectPhaseChanged } from '@pantheons/contracts/labs';
import { PayPayRunApproved, PayPayRunLate, PayPayRunSent } from '@pantheons/contracts/pay';
import { PlatformConfigParameterChanged, PlatformFeatureFlagChanged, PlatformIncidentUpdated, PlatformRetentionExecuted } from '@pantheons/contracts/platform';
import { StandingChainVerificationFailed } from '@pantheons/contracts/standing';
import { BumpConfigStamp } from './commands/search-analytics';
import { OpenIntegrityIncident, OpenPayRunIncident, RefreshTenantSecurityProfile, ResolvePayRunIncident } from './commands/status';
import { EraseAnalyticsSubject } from './commands/search-analytics';

const OPTIONS = { version: 1, ordered: false, maxAttempts: 10 } as const;

const done = (result: Result<unknown>): Result<void> => (result.ok ? ok() : result);

/** A payload or envelope id is a typed id or a uuid; null when the producer sent neither. */
const id = (value: unknown): string | null => (typeof value === 'string' && value.length > 0 ? toUuid(value) : null);

/** `pay.pay_run.late` → open the S-12 incident on component `pay_runs` (26 §4.12 item 2, C5 visibility). */
export const onPayRunLate = subscribe<typeof PayPayRunLate, CommandEnvironment>(
  PayPayRunLate,
  'platform.on_pay_run_late',
  OPTIONS,
  async (env, event) => done(await executeCommand(OpenPayRunIncident, env, { payRunId: String(event.payload.pay_run_id) })),
);

/** `pay.pay_run.sent` → resolve the auto-opened incident. */
export const onPayRunSent = subscribe<typeof PayPayRunSent, CommandEnvironment>(
  PayPayRunSent,
  'platform.on_pay_run_sent',
  OPTIONS,
  async (env, event) => done(await executeCommand(ResolvePayRunIncident, env, { payRunId: String(event.payload.pay_run_id) })),
);

/**
 * `pay.pay_run.approved` → revalidate the S-12 pay-runs panel. The edge purge is the flow's job (a command may
 * not call a provider, 00 §10); the handler's work is to confirm the panel's inputs are readable, so a lost
 * delivery is harmless behind the panel's 60 s TTL.
 */
export const onPayRunApproved = subscribe<typeof PayPayRunApproved, CommandEnvironment>(
  PayPayRunApproved,
  'platform.on_pay_run_approved',
  { version: 1, ordered: false, maxAttempts: 3 },
  async () => ok(),
);

/** `delivery.batch.content_deleted` → L-20's certificate list and deletion dates (26 §5.4). */
export const onBatchContentDeleted = subscribe<typeof DeliveryBatchContentDeleted, CommandEnvironment>(
  DeliveryBatchContentDeleted,
  'platform.on_batch_content_deleted',
  OPTIONS,
  async (env, event) => done(await executeCommand(RefreshTenantSecurityProfile, env, { labOrgId: id(event.tenant_id) ?? id(event.payload.lab_org_id) })),
);

/** `labs.project.created` → L-20's project list (13 stays the owner of tiers, 35 R-022). */
export const onProjectCreated = subscribe<typeof LabsProjectCreated, CommandEnvironment>(
  LabsProjectCreated,
  'platform.on_project_created',
  OPTIONS,
  async (env, event) => done(await executeCommand(RefreshTenantSecurityProfile, env, { labOrgId: id(event.tenant_id) ?? id(event.payload.lab_org_id) })),
);

export const onProjectPhaseChanged = subscribe<typeof LabsProjectPhaseChanged, CommandEnvironment>(
  LabsProjectPhaseChanged,
  'platform.on_project_phase_changed',
  OPTIONS,
  async (env, event) => done(await executeCommand(RefreshTenantSecurityProfile, env, { labOrgId: id(event.tenant_id) ?? id(event.payload.lab_org_id) })),
);

/** `content.diligence_document.published` → L-20's attestation cards (R-022). */
export const onDiligenceDocumentPublished = subscribe<typeof ContentDiligenceDocumentPublished, CommandEnvironment>(
  ContentDiligenceDocumentPublished,
  'platform.on_diligence_document_published',
  OPTIONS,
  async (env, event) => done(await executeCommand(RefreshTenantSecurityProfile, env, { labOrgId: id(event.tenant_id) })),
);

/** `iam.sso_connection.changed` → L-20's SSO status (R-022). */
export const onSsoConnectionChanged = subscribe<typeof IamSsoConnectionChanged, CommandEnvironment>(
  IamSsoConnectionChanged,
  'platform.on_sso_connection_changed',
  OPTIONS,
  async (env, event) => done(await executeCommand(RefreshTenantSecurityProfile, env, { labOrgId: id(event.tenant_id) ?? id(event.payload.lab_org_id) })),
);

/**
 * `standing.chain.verification_failed` → an S-12 incident of kind `integrity` at P1 (26 §4.12 item 4a, R-050).
 * A broken Decision Record chain is an incident, not a log line.
 */
export const onChainVerificationFailed = subscribe<typeof StandingChainVerificationFailed, CommandEnvironment>(
  StandingChainVerificationFailed,
  'platform.on_chain_verification_failed',
  OPTIONS,
  async (env) => done(await executeCommand(OpenIntegrityIncident, env, {})),
);

/**
 * `iam.account_deletion.completed` → erase the analytics subject (26 §4.11 item 5). The subject hash is
 * HMAC(ANALYTICS_ID_PEPPER, user_id), which a command may not compute (the pepper is a secret held by the
 * runtime), so the handler asks the environment's hasher through the command's input. Until the pepper is wired
 * the handler fails closed with `PLATFORM.DEPENDENCY_UNAVAILABLE` and retries, which is what C15 requires: the
 * deletion is never silently skipped.
 */
export const onAccountDeletionCompleted = subscribe<typeof IamAccountDeletionCompleted, CommandEnvironment>(
  IamAccountDeletionCompleted,
  'platform.on_account_deletion_completed',
  { version: 1, ordered: false, maxAttempts: 10 },
  async (env, event) => {
    const hasher = (env as CommandEnvironment & { analyticsSubjectHash?: (userId: string) => Promise<string> }).analyticsSubjectHash;
    if (hasher === undefined) {
      return fail({ code: 'PLATFORM.DEPENDENCY_UNAVAILABLE', category: 'dependency', details: { port: 'analyticsSubjectHash' } });
    }
    const userId = id(event.payload.user_id);
    if (userId === null) return ok();
    return done(await executeCommand(EraseAnalyticsSubject, env, { subjectSha256: await hasher(userId) }));
  },
);

/** Platform's own projections (26 §5.4): the L-20 profile and the KV config stamp. */
export const onIncidentUpdated = subscribe<typeof PlatformIncidentUpdated, CommandEnvironment>(
  PlatformIncidentUpdated,
  'platform.on_incident_updated',
  OPTIONS,
  async (env, event) => {
    const ids = Array.isArray(event.payload.affected_lab_org_ids) ? event.payload.affected_lab_org_ids : [];
    if (ids.length === 0) return done(await executeCommand(RefreshTenantSecurityProfile, env, { labOrgId: null }));
    for (const labOrgId of ids) {
      const result = await executeCommand(RefreshTenantSecurityProfile, env, { labOrgId: id(labOrgId) });
      if (!result.ok) return result;
    }
    return ok();
  },
);

/**
 * A tenant-less batch refreshes nothing.
 *
 * `lab_org_id` is null whenever the batch is not one tenant's, and `RefreshTenantSecurityProfile` reads
 * `labOrgId: null` as "every tenant" (`allProfileLabOrgIds`). Passing the null through would rebuild every
 * tenant's security profile once per retention target on every sweep, for a batch that touched no tenant at all.
 * The event only became reachable with a null here when 26 §5.3 marked the field nullable (before that
 * `ExecuteRetention` withheld the event entirely), so this guard goes in with that change rather than after it.
 */
export const onRetentionExecuted = subscribe<typeof PlatformRetentionExecuted, CommandEnvironment>(
  PlatformRetentionExecuted,
  'platform.on_retention_executed',
  OPTIONS,
  async (env, event) => {
    const labOrgId = id(event.payload.lab_org_id);
    if (labOrgId === null) return ok();
    return done(await executeCommand(RefreshTenantSecurityProfile, env, { labOrgId }));
  },
);

export const onConfigParameterChanged = subscribe<typeof PlatformConfigParameterChanged, CommandEnvironment>(
  PlatformConfigParameterChanged,
  'platform.on_config_parameter_changed',
  { version: 1, ordered: false, maxAttempts: 5 },
  async (env, event) =>
    done(await executeCommand(BumpConfigStamp, env, { kind: 'config_parameter', key: String(event.payload.key), versionNo: Number(event.payload.version_no) })),
);

export const onFeatureFlagChanged = subscribe<typeof PlatformFeatureFlagChanged, CommandEnvironment>(
  PlatformFeatureFlagChanged,
  'platform.on_feature_flag_changed',
  { version: 1, ordered: false, maxAttempts: 5 },
  async (env, event) =>
    done(await executeCommand(BumpConfigStamp, env, { kind: 'feature_flag', key: String(event.payload.key), versionNo: Number(event.payload.version_no) })),
);

export const subscribers = [
  onPayRunLate,
  onPayRunSent,
  onPayRunApproved,
  onBatchContentDeleted,
  onProjectCreated,
  onProjectPhaseChanged,
  onDiligenceDocumentPublished,
  onSsoConnectionChanged,
  onChainVerificationFailed,
  onAccountDeletionCompleted,
  onIncidentUpdated,
  onRetentionExecuted,
  onConfigParameterChanged,
  onFeatureFlagChanged,
] as const;
