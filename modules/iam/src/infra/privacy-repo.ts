/**
 * The reads behind E-49 and E-50 that live in 26's tables (10 §5.2 `GetPrivacyOverview`, `GetSecurityEvents`).
 *
 * All three are read as the actor, so 26's own policies decide: `audit_log__select__own_security` shows a
 * person their own sign-ins, permission changes and exports; `retention_policies__select__public` shows the
 * published, practitioner-visible schedule; `deletion_receipts__select__practitioner` shows the receipts
 * about them. Nothing here widens any of that.
 */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export interface SecurityEventRow {
  readonly at: string;
  readonly action: string;
  readonly objectType: string;
  readonly cityRegion: string | null;
  readonly deviceLabel: string | null;
  readonly detail: string | null;
}

/**
 * The E-50 list: the person's own sign-ins, sign-outs, permission changes, exports and the pay-method change
 * 17 reports (`35` R-049). The audit row's `details` is written by us and carries no personal data, so the
 * one field we surface is the change name.
 */
export async function listOwnSecurityEvents(tx: DbTransaction, userId: string, limit: number): Promise<SecurityEventRow[]> {
  const rows = await sqlOf(tx)<
    { recorded_at: Date; action: string; object_type: string; ip_region: string | null; details: Record<string, unknown> }[]
  >`
    select a.recorded_at, a.action, a.object_type, a.ip_region, a.details
      from platform.audit_log a
     where a.subject_user_id = ${userId}
     order by a.recorded_at desc
     limit ${limit}`;
  return rows.map((r) => {
    const details = r.details;
    const named = ['security_event', 'change', 'protective_lock', 'shell', 'kind'].map((k) => details[k]).find((v) => typeof v === 'string');
    return {
      at: r.recorded_at.toISOString(),
      action: r.action,
      objectType: r.object_type,
      cityRegion: r.ip_region,
      deviceLabel: typeof details['device_label'] === 'string' ? (details['device_label'] as string) : null,
      detail: typeof named === 'string' ? named : null,
    };
  });
}

export interface PrivacyOverview {
  readonly retention: readonly { readonly categoryCode: string; readonly name: string; readonly period: string; readonly basis: string | null }[];
  readonly receipts: readonly { readonly ref: string; readonly module: string; readonly status: 'executed' | 'held'; readonly executedAt: string; readonly categoryCode: string | null }[];
  readonly contactPointCount: number;
  readonly activeSessionCount: number;
  readonly hasPractitionerRecord: boolean;
}

/** E-49's "What we hold and for how long", assembled from 26's published schedule and receipts. */
export async function readPrivacyOverview(tx: DbTransaction, practitionerId: string | null): Promise<PrivacyOverview> {
  const sql = sqlOf(tx);
  const retention = await sql<{ category_code: string; data_description: string; practitioner_label: string | null; retain_days: number | null; trigger_basis: string; legal_basis: string }[]>`
    select p.category_code, p.data_description, p.practitioner_label, p.retain_days, p.trigger_basis, p.legal_basis
      from platform.retention_policies p
     where p.status = 'published' and p.is_practitioner_visible
     order by p.category_code`;
  const receipts = await sql<{ ref: string; owner_module: string; status: 'executed' | 'held'; executed_at: Date; category_code: string | null }[]>`
    select d.ref, d.owner_module, d.status, d.executed_at, d.category_code
      from platform.deletion_receipts d
     order by d.executed_at desc
     limit 100`;
  const counts = await sql<{ contact_points: number; sessions: number }[]>`
    select (select count(*)::int from iam.contact_points cp where cp.status in ('unverified','verified')) as contact_points,
           (select count(*)::int from iam.session_contexts sc where sc.revoked_at is null and sc.absolute_expires_at > now()) as sessions`;
  return {
    retention: retention.map((r) => ({
      categoryCode: r.category_code,
      // The practitioner-facing label when Legal has written one; otherwise the plain data description.
      name: r.practitioner_label ?? r.data_description,
      period: r.retain_days === null ? r.trigger_basis : `${r.retain_days} days after ${r.trigger_basis}`,
      basis: r.legal_basis,
    })),
    receipts: receipts.map((r) => ({
      ref: r.ref,
      module: r.owner_module,
      status: r.status,
      executedAt: r.executed_at.toISOString(),
      categoryCode: r.category_code,
    })),
    contactPointCount: counts[0]?.contact_points ?? 0,
    activeSessionCount: counts[0]?.sessions ?? 0,
    hasPractitionerRecord: practitionerId !== null,
  };
}

/** IAM's own part of the E-49 archive (`34` §9.4): access facts, never secrets and never hashes of secrets. */
export async function readExportPart(tx: DbTransaction, practitionerId: string): Promise<{ parts: Record<string, unknown>; fileIds: string[] }> {
  const sql = sqlOf(tx);
  const user = await sql<
    { id: string; status: string; actor_kinds_held: string[]; signup_host: string; locale: string; time_zone: string; first_signed_in_at: Date; last_signed_in_at: Date; mfa_enrolled_at: Date | null }[]
  >`
    select u.id, u.status, u.actor_kinds_held, u.signup_host, u.locale, u.time_zone, u.first_signed_in_at,
           u.last_signed_in_at, u.mfa_enrolled_at
      from iam.users u
      join app.practitioner_user_facts(${practitionerId}) f on f.user_id = u.id`;
  const userId = user[0]?.id ?? null;
  if (userId === null) return { parts: { user: null }, fileIds: [] };
  const contactPoints = await sql<{ kind: string; value_normalised: string | null; status: string; verified_at: Date | null; consent_security_messages_at: Date | null; consent_alerts_at: Date | null; is_bouncing: boolean }[]>`
    select cp.kind, cp.value_normalised, cp.status, cp.verified_at, cp.consent_security_messages_at,
           cp.consent_alerts_at, cp.is_bouncing
      from iam.contact_points cp where cp.user_id = ${userId} order by cp.kind, cp.id`;
  const sessions = await sql<{ host: string; device_label: string | null; ip_city_region: string | null; created_at: Date; last_seen_at: Date; revoked_at: Date | null; revoked_reason: string | null }[]>`
    select sc.host, sc.device_label, sc.ip_city_region, sc.created_at, sc.last_seen_at, sc.revoked_at, sc.revoked_reason
      from iam.session_contexts sc where sc.user_id = ${userId} order by sc.created_at desc limit 500`;
  const exports = await sql<{ requested_at: Date; status: string; ready_at: Date | null; download_count: number }[]>`
    select d.requested_at, d.status, d.ready_at, d.download_count
      from iam.data_export_requests d where d.user_id = ${userId} order by d.requested_at desc`;
  const closures = await sql<{ requested_at: Date; status: string; cooling_off_ends_at: Date; cancelled_at: Date | null }[]>`
    select c.requested_at, c.status, c.cooling_off_ends_at, c.cancelled_at
      from iam.account_closures c where c.user_id = ${userId} order by c.requested_at desc`;
  const declarations = await sql<{ subject_type: string; kind: string; recorded_at: Date }[]>`
    select cd.subject_type, cd.kind, cd.recorded_at
      from iam.conflict_declarations cd where cd.user_id = ${userId} order by cd.recorded_at desc`;
  const u = user[0];
  return {
    parts: {
      user: {
        status: u?.status,
        actorKindsHeld: u?.actor_kinds_held,
        signupHost: u?.signup_host,
        locale: u?.locale,
        timeZone: u?.time_zone,
        firstSignedInAt: u?.first_signed_in_at.toISOString(),
        lastSignedInAt: u?.last_signed_in_at.toISOString(),
        twoStepSignInEnrolledAt: u?.mfa_enrolled_at?.toISOString() ?? null,
      },
      contactPoints: contactPoints.map((c) => ({
        kind: c.kind,
        value: c.value_normalised,
        status: c.status,
        verifiedAt: c.verified_at?.toISOString() ?? null,
        consentSecurityMessagesAt: c.consent_security_messages_at?.toISOString() ?? null,
        consentAlertsAt: c.consent_alerts_at?.toISOString() ?? null,
        isBouncing: c.is_bouncing,
      })),
      sessions: sessions.map((s) => ({
        host: s.host,
        device: s.device_label,
        location: s.ip_city_region,
        startedAt: s.created_at.toISOString(),
        lastSeenAt: s.last_seen_at.toISOString(),
        endedAt: s.revoked_at?.toISOString() ?? null,
        endedReason: s.revoked_reason,
      })),
      dataExportRequests: exports.map((e) => ({
        requestedAt: e.requested_at.toISOString(),
        status: e.status,
        readyAt: e.ready_at?.toISOString() ?? null,
        downloadCount: e.download_count,
      })),
      accountClosures: closures.map((c) => ({
        requestedAt: c.requested_at.toISOString(),
        status: c.status,
        coolingOffEndsAt: c.cooling_off_ends_at.toISOString(),
        cancelledAt: c.cancelled_at?.toISOString() ?? null,
      })),
      // Kinds and dates only: the note a person wrote about a conflict is their own, and the subject is not
      // named in an export the subject could end up reading.
      conflictDeclarations: declarations.map((d) => ({ subjectType: d.subject_type, kind: d.kind, declaredAt: d.recorded_at.toISOString() })),
    },
    fileIds: [],
  };
}
