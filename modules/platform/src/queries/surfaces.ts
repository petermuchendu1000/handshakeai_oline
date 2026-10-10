/**
 * The queries the pages read (26 §5.2): L-19's audit log and summary, the ops audit drawer, the `ERR-` lookup,
 * retention policies and deletion receipts, L-20's tenant security composite, S-07/S-08/S-12's service status,
 * search and the S-06 suggestions, A-29's schedules, runs, dead letters, parameters and proposals.
 *
 * Every one runs under the caller's RLS; none widens a policy. Where a query reads a staff-only table it
 * authorises the actor first (37 §3 "visibility is RLS").
 */
import {
  GetAnalyticsConsent,
  GetAuditLog,
  GetAuditSummary,
  GetAuditTrail,
  GetConfigParameter,
  GetDeletionReceipt,
  GetOpsHealth,
  GetServiceStatus,
  GetTenantSecurity,
  ListChangeProposals,
  ListConfigParameters,
  ListDeadLetters,
  ListDeletionReceipts,
  ListIncidents,
  ListJobRuns,
  ListRetentionPolicies,
  ListSchedules,
  ListSigningKeys,
  LookupErrorReference,
  Search,
  SuggestForMissingRoute,
} from '@pantheons/contracts/platform';
import { defineQuery, fail, isCommitmentParameterKey, isStaff, ok, type Instant } from '@pantheons/kernel';
import { aggregatedLines, auditSummary, auditTrail, errorReference, staffAuditRows, tenantAuditRows } from '../infra/audit';
import { listParameters, listProposals, listSchedules as listSchedulesInfra, parameterAt, parameterByKey } from '../infra/config';
import { sql } from '../infra/db';
import { listPublishedPolicies, listReceipts, receiptByRef } from '../infra/retention';
import { criticalScheduleStates, currentConsents, listDeadLetters as listDeadLettersInfra, listJobRuns as listJobRunsInfra, opsHealthCounts, search as searchInfra, slosLatest, suggestForTokens } from '../infra/search';
import { activeWindows, listAssessments, listSigningKeys as listSigningKeysInfra, profileFor, publicIncidents, upcomingWindows } from '../infra/status';
import { pathTokens } from '../domain/text-lint';

// ---------------------------------------------------------------------------------------------------------
// Audit (L-19, A-29, the ops audit drawer, E-50)
// ---------------------------------------------------------------------------------------------------------

export const getAuditLog = defineQuery(GetAuditLog, {
  authorize: (actor) => actor.kind === 'lab_member' || isStaff(actor),
  handler: async (ctx, input) => {
    const filters = {
      labOrgId: input.labOrgId ?? ctx.actor.labOrgId ?? null,
      from: input.from ?? null,
      to: input.to ?? null,
      actorKind: input.actorKind ?? null,
      action: input.action ?? null,
      result: input.result ?? null,
      cursor: input.cursor ?? null,
      limit: input.limit,
    };
    const rows = ctx.actor.kind === 'staff' ? await staffAuditRows(ctx.tx, filters) : await tenantAuditRows(ctx.tx, filters);
    const aggregated = await aggregatedLines(ctx.tx, { labOrgId: filters.labOrgId, from: filters.from, to: filters.to });
    const last = rows.at(-1);
    return ok({ rows, aggregated, nextCursor: rows.length === filters.limit && last ? last.recordedAt : null });
  },
});

export const getAuditSummary = defineQuery(GetAuditSummary, {
  authorize: (actor) => actor.kind === 'lab_member' || isStaff(actor),
  handler: async (ctx, input) => {
    const summary = await auditSummary(ctx.tx, {
      labOrgId: input.labOrgId ?? ctx.actor.labOrgId ?? null,
      from: input.from ?? null,
      to: input.to ?? null,
    });
    return ok({ ...summary, asOf: ctx.now });
  },
});

export const getAuditTrail = defineQuery(GetAuditTrail, {
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => ok(await auditTrail(ctx.tx, input)),
});

export const lookupErrorReference = defineQuery(LookupErrorReference, {
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => ok(await errorReference(ctx.tx, input.code)),
});

// ---------------------------------------------------------------------------------------------------------
// Retention (E-49, E-51, L-15, L-20, S-14)
// ---------------------------------------------------------------------------------------------------------

export const listRetentionPolicies = defineQuery(ListRetentionPolicies, {
  handler: async (ctx, input) => {
    const policies = await listPublishedPolicies(ctx.tx, input.audience);
    return ok(policies.map((p) => ({
      policyId: p.policyId,
      categoryCode: p.categoryCode,
      versionNo: p.versionNo,
      practitionerLabel: p.practitionerLabel,
      dataDescription: p.dataDescription,
      purposeText: p.purposeText,
      retainDays: p.retainDays,
      triggerBasis: p.triggerBasis,
      legalBasis: p.legalBasis,
      isProvisional: p.isProvisional,
      effectiveFrom: p.effectiveFrom,
    })));
  },
});

export const listDeletionReceipts = defineQuery(ListDeletionReceipts, {
  handler: async (ctx, input) =>
    ok(await listReceipts(ctx.tx, { labOrgId: input.labOrgId ?? ctx.actor.labOrgId ?? null, categoryCode: input.categoryCode ?? null, limit: input.limit })),
});

export const getDeletionReceipt = defineQuery(GetDeletionReceipt, {
  handler: async (ctx, input) => ok(await receiptByRef(ctx.tx, input.ref)),
});

// ---------------------------------------------------------------------------------------------------------
// Service status (S-07, S-08, S-12) and tenant security (L-20, M-32)
// ---------------------------------------------------------------------------------------------------------

export const getServiceStatus = defineQuery(GetServiceStatus, {
  handler: async (ctx, input) => {
    const openIncidents = await publicIncidents(ctx.tx, { component: input.component ?? null, includeResolved: false, limit: 20 });
    const active = await activeWindows(ctx.tx);
    const upcoming = await upcomingWindows(ctx.tx);
    // The tenant flag is only for that tenant's own members and staff (26 §5.2); everyone else gets null, which
    // the pages render as "we cannot say", never as "no".
    const labOrgId = input.labOrgId ?? null;
    const maySeeTenant =
      labOrgId !== null && (ctx.actor.kind === 'staff' || (ctx.actor.kind === 'lab_member' && ctx.actor.labOrgId === labOrgId));
    let affectsYourData: boolean | null = null;
    if (maySeeTenant) {
      const rows = await sql(ctx.tx)<{ n: number }[]>`
        select count(*)::int as n from platform.incidents
         where status <> 'resolved' and affects_tenant_data and ${labOrgId}::uuid = any (affected_lab_org_ids)`;
      affectsYourData = (rows[0]?.n ?? 0) > 0;
    }
    return ok({ openIncidents, activeMaintenance: active, upcomingMaintenance: upcoming, affectsYourData, asOf: ctx.now });
  },
});

export const listIncidents = defineQuery(ListIncidents, {
  handler: async (ctx, input) => ok(await publicIncidents(ctx.tx, { component: null, includeResolved: input.includeResolved, limit: input.limit })),
});

export const listSigningKeys = defineQuery(ListSigningKeys, {
  handler: async (ctx, input) => ok(await listSigningKeysInfra(ctx.tx, input.purpose ?? null)),
});

/**
 * GetTenantSecurity (26 §5.2, §4.13). The composite L-20 renders. Project tiers, attestation documents, the
 * subprocessor list and policy documents stay owned by 13 and 23: L-20's page composes them beside this result,
 * so Platform never reads another schema. `labBreachNoticeHours` is null until C16's parameter is approved in 25
 * — the page then renders the pre-live copy variant rather than stating a window we have not set (D-14).
 */
export const getTenantSecurity = defineQuery(GetTenantSecurity, {
  handler: async (ctx, input) => {
    const labOrgId = input.labOrgId ?? ctx.actor.labOrgId ?? null;
    const maySeeTenant =
      labOrgId !== null && (ctx.actor.kind === 'staff' || (ctx.actor.kind === 'lab_member' && ctx.actor.labOrgId === labOrgId));
    const profile = maySeeTenant ? await profileFor(ctx.tx, labOrgId) : null;
    const assessments = await listAssessments(ctx.tx);
    const policies = await listPublishedPolicies(ctx.tx, 'lab');
    const receipts = maySeeTenant ? await listReceipts(ctx.tx, { labOrgId, categoryCode: null, limit: 20 }) : [];
    const keys = await listSigningKeysInfra(ctx.tx, null);
    const openIncidents = await publicIncidents(ctx.tx, { component: null, includeResolved: false, limit: 50 });
    const hours = await ctx.getParameter<unknown>('C16.lab_breach_notice_hours', ctx.now);
    const labBreachNoticeHours = hours.ok && typeof hours.value.value === 'number' ? hours.value.value : null;
    return ok({
      profile: profile === null
        ? null
        : {
            labOrgId: profile.labOrgId,
            dataRegion: profile.dataRegion,
            storageRegion: profile.storageRegion,
            lastSecurityReviewOn: profile.lastSecurityReviewOn,
            openFindingsCount: profile.openFindingsCount,
            incidentState: profile.incidentState,
            lastContentDeletedOn: profile.lastContentDeletedOn,
          },
      assessments,
      retentionPolicies: policies.map((p) => ({ categoryCode: p.categoryCode, practitionerLabel: p.practitionerLabel, retainDays: p.retainDays, isProvisional: p.isProvisional })),
      deletionReceipts: receipts,
      signingKeys: keys.map((k) => ({ keyRef: k.keyRef, purpose: k.purpose, status: k.status, publicKey: k.publicKey, fingerprintSha256: k.fingerprintSha256, activatedAt: k.activatedAt })),
      openIncidentCount: openIncidents.length,
      labBreachNoticeHours,
      asOf: ctx.now,
    });
  },
});

// ---------------------------------------------------------------------------------------------------------
// Jobs, outbox and health (A-01 platform tile, A-29 Platform tab)
// ---------------------------------------------------------------------------------------------------------

export const listSchedules = defineQuery(ListSchedules, {
  authorize: (actor) => isStaff(actor),
  handler: async (ctx) => ok(await listSchedulesInfra(ctx.tx)),
});

export const listJobRuns = defineQuery(ListJobRuns, {
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => ok(await listJobRunsInfra(ctx.tx, { jobName: input.jobName ?? null, status: input.status ?? null, limit: input.limit })),
});

export const listDeadLetters = defineQuery(ListDeadLetters, {
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => ok(await listDeadLettersInfra(ctx.tx, input.limit)),
});

export const getOpsHealth = defineQuery(GetOpsHealth, {
  authorize: (actor) => isStaff(actor) || actor.kind === 'system',
  handler: async (ctx) => {
    const counts = await opsHealthCounts(ctx.tx);
    const schedules = await criticalScheduleStates(ctx.tx);
    const slos = await slosLatest(ctx.tx);
    return ok({ ...counts, criticalSchedules: schedules, slos, asOf: ctx.now });
  },
});

// ---------------------------------------------------------------------------------------------------------
// Search (S-06, M-04, M-16, E-16, E-52) and consent
// ---------------------------------------------------------------------------------------------------------

export const search = defineQuery(Search, {
  handler: async (ctx, input) => ok(await searchInfra(ctx.tx, { q: input.q, docType: input.docType ?? null, limit: input.limit })),
});

/**
 * SuggestForMissingRoute (26 §4.10 item 3). The reason variants S-06 renders. A lab host returns the same
 * `no_access` for "not found" and "no access", so a 404 never reveals whether a project exists in another org.
 */
export const suggestForMissingRoute = defineQuery(SuggestForMissingRoute, {
  handler: async (ctx, input) => {
    const tokens = pathTokens(input.path);
    const suggestions = await suggestForTokens(ctx.tx, tokens);
    const reason = input.surface === 'labs' ? 'no_access' : 'unknown';
    return ok({ reason, suggestions: suggestions.slice(0, 3) });
  },
});

export const getAnalyticsConsent = defineQuery(GetAnalyticsConsent, {
  handler: async (ctx, input) => ok(await currentConsents(ctx.tx, input.subjectSha256)),
});

// ---------------------------------------------------------------------------------------------------------
// Configuration (A-29, A-27 read, every page stating a parameter)
// ---------------------------------------------------------------------------------------------------------

export const getConfigParameter = defineQuery(GetConfigParameter, {
  handler: async (ctx, input) => {
    if (isCommitmentParameterKey(input.key)) {
      // A C-prefixed key belongs to 25 and is read through ops.GetCommitmentParameter (26 §1.2).
      return fail({ code: 'PLATFORM.COMMITMENT_PARAMETER_IN_25', category: 'validation', details: { key: input.key } });
    }
    const parameter = await parameterByKey(ctx.tx, input.key);
    if (parameter === null) return ok(null);
    // Non-public parameters are server-side only: an anonymous or practitioner caller gets nothing (26 §5.2).
    if (!parameter.isPublic && ctx.actor.kind !== 'staff' && ctx.actor.kind !== 'system') return ok(null);
    const resolved = await parameterAt(ctx.tx, input.key, (input.at ?? ctx.now) as Instant);
    if (resolved === null) return ok(null);
    return ok({
      key: input.key,
      value: resolved.value,
      valueType: resolved.valueType,
      unit: parameter.unit,
      versionNo: resolved.versionNo,
      effectiveFrom: resolved.effectiveFrom,
      isPublic: parameter.isPublic,
    });
  },
});

export const listConfigParameters = defineQuery(ListConfigParameters, {
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => {
    const parameters = await listParameters(ctx.tx, input.ownerModule ?? null);
    return ok(parameters.map((p) => ({
      key: p.key,
      ownerModule: p.ownerModule,
      valueType: p.valueType,
      unit: p.unit,
      description: p.description,
      isPublic: p.isPublic,
      isConsequential: p.isConsequential,
      requiresTwoPerson: p.requiresTwoPerson,
      currentValue: p.currentValue,
      currentVersionNo: p.currentVersionNo,
      effectiveFrom: p.effectiveFrom,
    })));
  },
});

export const listChangeProposals = defineQuery(ListChangeProposals, {
  authorize: (actor) => isStaff(actor),
  handler: async (ctx, input) => ok(await listProposals(ctx.tx, input.status ?? null)),
});
