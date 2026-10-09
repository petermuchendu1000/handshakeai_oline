/**
 * Queries 22 calls in other modules (22 §8: 10 recipients and addresses, 23 copy gates, owners' facts queries).
 * 10 documents these queries (10 §5.2: GetDeliveryAddress, GetContactPointConsents, ListLabMembers, ListEligibleStaff)
 * but `@pantheons/contracts/iam` does not type them yet, so the shapes 22 needs are fixed here and reported to the
 * contracts owner. A query no module registered answers `<MODULE>.QUERY_NOT_REGISTERED`; Notify then fails closed
 * with `COMMS.RECIPIENTS_UNAVAILABLE` (dependency) and the event is retried (22 §8 "Query failure → retry").
 * [decided in build: input and output shapes; 10 §5.2 names the queries and their purpose only.]
 */
import { queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';

const uuid = z.uuid();

/** 10 §5.2 `GetDeliveryAddress`: the verified primary email or phone for one message (system only, audited). */
export const GetDeliveryAddress = queryDescriptor({
  name: 'iam.GetDeliveryAddress',
  input: z.object({ userId: uuid.optional(), practitionerId: uuid.optional(), staffMemberId: uuid.optional(), channel: z.enum(['email', 'sms', 'in_app']) }),
  output: z
    .object({
      userId: uuid,
      recipientKind: z.enum(['practitioner', 'lab_member', 'staff']),
      practitionerId: uuid.nullable(),
      labOrgId: uuid.nullable(),
      locale: z.string(),
      timeZone: z.string(),
      address: z.string().nullable(),
      /** 10's keyed hash of the address (the hash 22's suppressions and reply routes use, R-070). */
      addressSha256: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
      contactPointId: uuid.nullable(),
      /** When the contact point last changed: `contact_point:verified` skips addresses changed in the last 72 h. */
      changedAt: z.string().nullable(),
      closed: z.boolean(),
    })
    .nullable(),
});

/** 10 §5.2 `GetContactPointConsents`: channel availability per user (E-48 SMS column, S-29). */
export const GetContactPointConsents = queryDescriptor({
  name: 'iam.GetContactPointConsents',
  input: z.object({ userId: uuid }),
  output: z.object({ emailVerified: z.boolean(), smsVerified: z.boolean(), whatsappVerified: z.boolean(), pushSubscribed: z.boolean() }),
});

/** 10 §5.2 `ListLabMembers` as a system caller: members of a tenant with role and project scope. */
export const ListLabMembers = queryDescriptor({
  name: 'iam.ListLabMembers',
  input: z.object({ labOrgId: uuid, roles: z.array(z.string()).optional() }),
  output: z.object({
    members: z.array(z.object({ userId: uuid, roleCode: z.string(), status: z.string(), projectIds: z.array(uuid) })),
  }),
});

/** 10 §5.2 `ListEligibleStaff`: active staff holding a role in a client and field scope. */
export const ListEligibleStaff = queryDescriptor({
  name: 'iam.ListEligibleStaff',
  input: z.object({ role: z.string(), labOrgId: uuid.nullable().optional(), projectId: uuid.nullable().optional(), fieldId: uuid.nullable().optional() }),
  output: z.object({ staff: z.array(z.object({ userId: uuid, staffMemberId: uuid, firstName: z.string().nullable().optional() })) }),
});

/** 23 `GetCopyGate`: a gate exists and renders live or pre-live per 25's claimability (fails closed to pre-live). */
export const GetCopyGate = queryDescriptor({
  name: 'content.GetCopyGate',
  input: z.object({ key: z.string() }),
  output: z.object({ exists: z.boolean(), variant: z.enum(['live', 'pre_live']) }).nullable(),
});
