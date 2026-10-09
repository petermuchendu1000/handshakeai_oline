/**
 * Recipient resolution (22 §4.1 step 2) and facts reads (step 3) through queries only: the subscriber never selects
 * from another module's tables. Every query is called in the subscriber's transaction as its system actor.
 */
import { factsQueryOutputSchema, type FactsQueryInput, type FactsQueryOutput } from '@pantheons/contracts/comms';
import { fail, ok, queryDescriptor, type DbTransaction, type QueryCaller, type Result } from '@pantheons/kernel';
import { z } from 'zod';
import type { CatalogueEvent, CatalogueType } from '../domain/catalogue';
import { COMMS_ERRORS } from '../domain/errors';
import { idsInField, parseRecipientRule } from '../domain/recipients';
import { GetDeliveryAddress, ListEligibleStaff, ListLabMembers } from './upstream';

export interface Recipient {
  readonly userId: string | null;
  readonly kind: 'practitioner' | 'lab_member' | 'staff' | 'visitor';
  readonly practitionerId: string | null;
  readonly labOrgId: string | null;
  readonly email: string | null;
  readonly emailSha256: string | null;
  readonly locale: string;
  readonly timeZone: string;
  /** contact_point:verified skips a contact point changed in the last 72 h (22 §2.2). */
  readonly requireSettledAddress: boolean;
}

const descriptors = new Map<string, ReturnType<typeof genericDescriptor>>();
function genericDescriptor(name: string) {
  return queryDescriptor({ name, input: z.record(z.string(), z.unknown()), output: z.unknown() });
}

/** Calls a registered query by key with the facts contract (22 §4.1 step 3; contract in @pantheons/contracts/comms). */
export async function callFactsQuery(query: QueryCaller, tx: DbTransaction, key: string, input: FactsQueryInput): Promise<Result<FactsQueryOutput>> {
  let d = descriptors.get(key);
  if (!d) {
    d = genericDescriptor(key);
    descriptors.set(key, d);
  }
  const result = await query(d, tx, input as never);
  if (!result.ok) return fail({ ...COMMS_ERRORS.factsUnavailable, details: { query: key, cause: result.error.code } });
  const parsed = factsQueryOutputSchema.safeParse(result.value);
  if (!parsed.success) return fail({ ...COMMS_ERRORS.factsUnavailable, details: { query: key, cause: 'OUTPUT_SHAPE' } });
  return ok(parsed.data);
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function individual(query: QueryCaller, tx: DbTransaction, key: { userId?: string; practitionerId?: string; staffMemberId?: string }, settled: boolean): Promise<Result<Recipient | null>> {
  const r = await query(GetDeliveryAddress, tx, { ...key, channel: 'in_app' });
  if (!r.ok) return fail({ ...COMMS_ERRORS.recipientsUnavailable, details: { query: GetDeliveryAddress.name, cause: r.error.code } });
  const v = r.value;
  if (v === null || v.closed) return ok(null);
  return ok({ userId: v.userId, kind: v.recipientKind, practitionerId: v.practitionerId, labOrgId: v.labOrgId, email: null, emailSha256: null, locale: v.locale, timeZone: v.timeZone, requireSettledAddress: settled });
}

/** Who receives one type for one event. Unknown rules fail closed. */
export async function resolveRecipients(
  query: QueryCaller,
  tx: DbTransaction,
  type: Pick<CatalogueType, 'key' | 'recipientRule' | 'factsQuery' | 'audience'>,
  event: CatalogueEvent,
  factsInput: FactsQueryInput,
): Promise<Result<Recipient[]>> {
  const rule = parseRecipientRule(type.recipientRule);
  if (rule === null) return fail({ ...COMMS_ERRORS.recipientsUnavailable, details: { rule: type.recipientRule } });
  const out: Recipient[] = [];
  const push = (r: Recipient | null) => {
    if (r && !out.some((o) => o.userId !== null && o.userId === r.userId)) out.push(r);
  };
  switch (rule.kind) {
    case 'subject_practitioner': {
      const practitionerId = event.subjectPractitionerId ?? str(event.payload['practitioner_id']);
      if (practitionerId === null) return ok([]);
      const r = await individual(query, tx, { practitionerId }, false);
      if (!r.ok) return r;
      push(r.value);
      break;
    }
    case 'contact_point_verified': {
      const userId = str(event.payload['user_id']) ?? str(event.payload['subject_user_id']);
      const practitionerId = userId ? null : event.subjectPractitionerId ?? str(event.payload['practitioner_id']);
      if (userId === null && practitionerId === null) return ok([]);
      const r = await individual(query, tx, userId ? { userId } : { practitionerId: practitionerId as string }, true);
      if (!r.ok) return r;
      push(r.value);
      break;
    }
    case 'event_user': {
      for (const id of idsInField(event.payload, rule.field)) {
        if (!UUID.test(id)) continue;
        const key = /practitioner/.test(rule.field) ? { practitionerId: id } : /staff/.test(rule.field) ? { staffMemberId: id } : { userId: id };
        const r = await individual(query, tx, key, false);
        if (!r.ok) return r;
        push(r.value);
      }
      break;
    }
    case 'tenant_role': {
      const labOrgId = event.tenantId ?? str(event.payload['lab_org_id']);
      if (labOrgId === null) return ok([]);
      const projectId = str(event.payload['project_id']);
      const members = await query(ListLabMembers, tx, { labOrgId, roles: [...rule.roles] });
      if (!members.ok) return fail({ ...COMMS_ERRORS.recipientsUnavailable, details: { query: ListLabMembers.name, cause: members.error.code } });
      for (const m of members.value.members) {
        if (m.status !== 'active' || !rule.roles.includes(m.roleCode)) continue;
        if (projectId !== null && m.projectIds.length > 0 && !m.projectIds.includes(projectId)) continue;
        const r = await individual(query, tx, { userId: m.userId }, false);
        if (!r.ok) return r;
        push(r.value ? { ...r.value, kind: 'lab_member', labOrgId } : null);
      }
      break;
    }
    case 'staff_role': {
      const labOrgId = rule.scope === 'tenant' || rule.scope === 'project' ? event.tenantId ?? str(event.payload['lab_org_id']) : null;
      const projectId = rule.scope === 'project' ? str(event.payload['project_id']) : null;
      const fieldId = rule.scope === 'field' ? str(event.payload['field_id']) : null;
      for (const role of rule.roles) {
        const staff = await query(ListEligibleStaff, tx, { role, labOrgId, projectId, fieldId });
        if (!staff.ok) return fail({ ...COMMS_ERRORS.recipientsUnavailable, details: { query: ListEligibleStaff.name, cause: staff.error.code } });
        for (const s of staff.value.staff) {
          const r = await individual(query, tx, { userId: s.userId }, false);
          if (!r.ok) return r;
          push(r.value ? { ...r.value, kind: 'staff' } : null);
        }
      }
      break;
    }
    case 'requester':
    case 'recipient_query':
    case 'topic': {
      const key = rule.kind === 'recipient_query' ? rule.queryKey : type.factsQuery;
      const res = await callFactsQuery(query, tx, key, { ...factsInput, purpose: 'recipients' });
      if (!res.ok) return fail({ ...COMMS_ERRORS.recipientsUnavailable, details: res.error.details ?? {} });
      for (const r of res.value.recipients ?? []) {
        if (r.userId === null) {
          if (!r.email) continue;
          out.push({ userId: null, kind: 'visitor', practitionerId: null, labOrgId: null, email: r.email, emailSha256: r.emailSha256 ?? null, locale: r.locale ?? 'en', timeZone: r.timeZone ?? 'UTC', requireSettledAddress: false });
          continue;
        }
        if (r.locale && r.timeZone) {
          push({ userId: r.userId, kind: r.kind, practitionerId: r.practitionerId ?? null, labOrgId: r.labOrgId ?? null, email: null, emailSha256: null, locale: r.locale, timeZone: r.timeZone, requireSettledAddress: false });
        } else {
          const looked = await individual(query, tx, { userId: r.userId }, false);
          if (!looked.ok) return looked;
          push(looked.value);
        }
      }
      break;
    }
  }
  return ok(out);
}

/** The verified delivery address for one email at Notify or send time. */
export async function deliveryAddress(query: QueryCaller, tx: DbTransaction, userId: string): Promise<Result<{ address: string | null; addressSha256: string | null; contactPointId: string | null; changedAt: string | null; timeZone: string; locale: string } | null>> {
  const r = await query(GetDeliveryAddress, tx, { userId, channel: 'email' });
  if (!r.ok) return fail({ ...COMMS_ERRORS.recipientsUnavailable, details: { query: GetDeliveryAddress.name, cause: r.error.code } });
  if (r.value === null || r.value.closed) return ok(null);
  return ok({ address: r.value.address, addressSha256: r.value.addressSha256, contactPointId: r.value.contactPointId, changedAt: r.value.changedAt, timeZone: r.value.timeZone, locale: r.value.locale });
}
