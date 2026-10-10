/**
 * Typed query descriptors for module 10 (33 §2.4 step 1), hand-written beside the generated names. Other modules
 * and the web app call IAM queries through these (`ctx.query(GetActorContext, tx, input)`); IAM registers the
 * implementations (`defineQuery(descriptor, …)` in `modules/iam/src/queries/`).
 */
import { instantSchema, queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';

/** The hosts a person signs in on (00 §5.1: the host decides the actor kind). Mirrors IAM's `domain/hosts.ts`. */
export const SIGN_IN_HOSTS = ['app', 'labs', 'ops'] as const;
export type SignInHost = (typeof SIGN_IN_HOSTS)[number];

const uuid = z.uuid();
const instant = instantSchema;

/** `GetActorContext` (10 §5.2): the actor of a verified token on a host, or `signed_out`. */
export const GetActorContext = queryDescriptor({
  name: 'iam.GetActorContext',
  input: z.object({ host: z.enum(SIGN_IN_HOSTS), userId: uuid, sessionId: uuid }),
  output: z.discriminatedUnion('status', [
    z.object({ status: z.literal('signed_out') }),
    z.object({
      status: z.literal('active'),
      kind: z.enum(['practitioner', 'lab_member', 'staff']),
      userId: uuid,
      sessionId: uuid,
      sessionContextId: uuid,
      /** Null while 11 is still creating the practitioner after sign-up (R-069 "setting up"). */
      practitionerId: uuid.nullable(),
      labOrgId: uuid.nullable(),
      staffRoles: z.array(z.string()),
      aal: z.enum(['aal1', 'aal2']),
      mfaEnrolled: z.boolean(),
      mfaRequirement: z.enum(['required', 'nudged']),
      limited: z.boolean(),
      deletionScheduled: z.boolean(),
      locale: z.string(),
      timeZone: z.string(),
      idleExpiresAt: instant,
      absoluteExpiresAt: instant,
      /** Write `last_seen_at` now (`iam.session_touch_seconds`, 10 §4.3 item 3). */
      needsTouch: z.boolean(),
      sliding: z.boolean(),
    }),
  ]),
});

/** `GetSignInStatus` (10 §5.2; S-02 poll, S-03): only for the browser holding the attempt's nonce. */
export const GetSignInStatus = queryDescriptor({
  name: 'iam.GetSignInStatus',
  input: z.object({ attemptId: uuid, browserNonceSha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  output: z
    .object({
      status: z.enum(['sent', 'completed', 'completed_elsewhere', 'expired']),
      emailMasked: z.string(),
      nextPath: z.string().nullable(),
      expiresAt: instant,
    })
    .nullable(),
});

/** `GetGatedRouteContext` (10 §5.2; S-05): the context-tab message key for `next`. Public, no personal data. */
export const GetGatedRouteContext = queryDescriptor({
  name: 'iam.GetGatedRouteContext',
  input: z.object({ nextPath: z.string().nullable() }),
  output: z.object({ contextKey: z.string().nullable() }),
});

/** `GetMfaStatus` (10 §5.2; S-04, E-50). Factor details come from the provider through the flow. */
export const GetMfaStatus = queryDescriptor({
  name: 'iam.GetMfaStatus',
  input: z.object({}),
  output: z.object({
    mfaEnrolled: z.boolean(),
    recoveryCodesRemaining: z.number().int().nonnegative(),
    requirement: z.enum(['required', 'nudged']),
    reason: z.enum(['staff', 'lab_role', 'lab_org_policy', 'restricted_engagement', 'referee']).nullable(),
  }),
});

/** `ListSessions` (10 §5.2; E-50 "Active sessions"). */
export const ListSessions = queryDescriptor({
  name: 'iam.ListSessions',
  input: z.object({}),
  output: z.array(
    z.object({
      sessionContextId: uuid,
      deviceLabel: z.string().nullable(),
      cityRegion: z.string().nullable(),
      host: z.enum(SIGN_IN_HOSTS),
      lastSeenAt: instant,
      createdAt: instant,
      isCurrent: z.boolean(),
    }),
  ),
});

/** `GetSessionExpiry` (10 §5.2; S-10 pre-expiry warning). */
export const GetSessionExpiry = queryDescriptor({
  name: 'iam.GetSessionExpiry',
  input: z.object({}),
  output: z.object({ idleExpiresAt: instant, absoluteExpiresAt: instant, extendable: z.boolean(), warnAt: instant }),
});

/** `ListStaffGrants` (10 §5.2; A-29 People and grants, thin). RLS decides which grants are visible. */
export const ListStaffGrants = queryDescriptor({
  name: 'iam.ListStaffGrants',
  input: z.object({ limit: z.number().int().min(1).max(200).default(50) }),
  output: z.object({
    staff: z.array(z.object({ staffMemberId: uuid, displayName: z.string(), team: z.string(), isExternal: z.boolean(), status: z.enum(['active', 'suspended', 'offboarded']) })),
    grants: z.array(
      z.object({
        grantId: uuid,
        staffMemberId: uuid,
        displayName: z.string().nullable(),
        roleCode: z.string(),
        roleName: z.string(),
        clientScope: z.enum(['all', 'listed']),
        clientCount: z.number().int().nonnegative(),
        fieldScope: z.enum(['all', 'listed']),
        startsAt: instant,
        expiresAt: instant,
        isBreakGlass: z.boolean(),
        state: z.enum(['active', 'scheduled', 'expired', 'revoked']),
      }),
    ),
  }),
});

// =============================================================================================================
// System-facing queries other modules depend on (10 §5.2, §6.1 last three rows; 35 R-070, R-085, R-149).
//
// Each shape is the UNION of the shapes the callers already fixed in their own `infra/upstream.ts` files
// (22, 24, 14, 12, 18, 19), so one registered implementation answers every caller: `executeQuery` validates
// against this descriptor, and a caller that re-parses with its own narrower descriptor sees the keys it
// named and drops the rest. [decided in build: the union; 10 §5.2 names the queries and their purpose only.]
// =============================================================================================================

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);

/**
 * `GetDeliveryAddress` (10 §5.2): where to send one message. System callers only (22, 24); each call is
 * audited as a `pii:direct` read. `null` when the person cannot be reached on that channel.
 */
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
      /** The verified address itself (`pii:direct`); null for `in_app` and when no verified point exists. */
      address: z.string().nullable(),
      /** IAM's keyed hash of the address: what 22's suppressions and reply routes key on (R-070). */
      addressSha256: sha256.nullable(),
      contactPointId: uuid.nullable(),
      /** When the contact point was last verified: 22 skips addresses changed in the last 72 h for p0 notices. */
      changedAt: z.string().nullable(),
      /** The address is bouncing or the account is deleted: 22 must not send (E-50 "We can't reach this address"). */
      closed: z.boolean(),
    })
    .nullable(),
});

/** `GetContactPointConsents` (10 §5.2): which channels a person has verified and consented to (22; E-48, S-29). */
export const GetContactPointConsents = queryDescriptor({
  name: 'iam.GetContactPointConsents',
  input: z.object({ userId: uuid }),
  output: z.object({
    emailVerified: z.boolean(),
    smsVerified: z.boolean(),
    whatsappVerified: z.boolean(),
    /** Web push is 22's own subscription record, not a contact point; always false from 10 (10 §1.2). */
    pushSubscribed: z.boolean(),
    consentSecurityMessagesAt: z.string().nullable(),
    consentAlertsAt: z.string().nullable(),
  }),
});

/** `GetContactEmailHash` (10, added in build for 12's intent conversion): the verified primary email hash. */
export const GetContactEmailHash = queryDescriptor({
  name: 'iam.GetContactEmailHash',
  input: z.object({ userId: uuid }),
  output: z.object({ emailSha256: sha256 }).nullable(),
});

/**
 * `FindUserByContactHash` (10 §5.2; 24's `OpenTicketFromEmail` sender match, 35 R-070/R-149): a user id only
 * when exactly one **verified** contact point matches the keyed hash; otherwise null. System only; audited.
 */
export const FindUserByContactHash = queryDescriptor({
  name: 'iam.FindUserByContactHash',
  input: z.object({ addressSha256: sha256, kind: z.enum(['email', 'phone']).default('email') }),
  output: z
    .object({
      userId: uuid,
      actorKind: z.enum(['practitioner', 'lab_member', 'staff']),
      practitionerId: uuid.nullable(),
      labOrgId: uuid.nullable(),
    })
    .nullable(),
});

/**
 * `ListEligibleStaff` (10 §5.2; 18 `AssignAppealReviewer`, 16, 12, 22 staff alerts, 24 advocate exclusions,
 * 14 two-person checks): active staff who hold a role (`role`) or a permission (`permission`) through an
 * active, non-break-glass grant whose client and field scopes cover the arguments, on an account that can
 * reach `aal2` (C16: staff permissions never apply below aal2, I-10-05).
 *
 * Separation of duties: anyone who has declared an active conflict with the subject in scope
 * (`labOrgId`, `subjectUserId`, `subjectPractitionerId`) is excluded, as is every id in `excludeUserIds`
 * (Ops §0.5; the caller passes the people it must not pick, e.g. the first approver and the requester).
 */
export const ListEligibleStaff = queryDescriptor({
  name: 'iam.ListEligibleStaff',
  input: z.object({
    role: z.string().optional(),
    permission: z.string().optional(),
    labOrgId: uuid.nullable().optional(),
    projectId: uuid.nullable().optional(),
    fieldId: uuid.nullable().optional(),
    subjectUserId: uuid.nullable().optional(),
    subjectPractitionerId: uuid.nullable().optional(),
    excludeUserIds: z.array(uuid).optional(),
    excludeTeams: z.array(z.string()).optional(),
  }),
  output: z.object({
    /** The shape 22, 24, 18 and 12 read. */
    staff: z.array(
      z.object({
        userId: uuid,
        staffMemberId: uuid,
        /** Staff display names are `pii:direct` by design (L-19); callers that only route use the ids. */
        firstName: z.string().nullable(),
        displayName: z.string(),
        team: z.string(),
        isExternal: z.boolean(),
        roleCodes: z.array(z.string()),
        fieldIds: z.array(uuid),
        mfaEnrolled: z.boolean(),
      }),
    ),
    /** The shape 14's two-person check reads. */
    users: z.array(z.object({ userId: uuid })),
  }),
});

/** `ListStaffWithRole` (10, added in build for 19's deciders and letter assigners on A-12). */
export const ListStaffWithRole = queryDescriptor({
  name: 'iam.ListStaffWithRole',
  input: z.object({ role: z.string(), fieldId: uuid.optional() }),
  output: z.array(z.object({ userId: uuid, staffMemberId: uuid, fieldIds: z.array(uuid) })),
});

/** `ListLabMembers` as a system caller (10 §5.2; 22 addresses a tenant's admins). */
export const ListLabMembers = queryDescriptor({
  name: 'iam.ListLabMembers',
  input: z.object({ labOrgId: uuid, roles: z.array(z.string()).optional() }),
  output: z.object({
    members: z.array(
      z.object({
        userId: uuid,
        membershipId: uuid,
        roleCode: z.string(),
        roleName: z.string(),
        status: z.string(),
        projectScope: z.enum(['all', 'selected']),
        projectIds: z.array(uuid),
        expiresAt: z.string().nullable(),
        joinedAt: z.string().nullable(),
      }),
    ),
    invitations: z.array(
      z.object({ invitationId: uuid, membershipId: uuid, emailMasked: z.string(), roleCode: z.string(), kind: z.enum(['member', 'guest']), status: z.string(), expiresAt: z.string(), sendCount: z.number().int().positive() }),
    ),
  }),
});

/** `GetReportingLine` (10 §5.2; 18 `ComputeConflictExclusions`, 16, 19 — 35 R-085): the manager chain. */
export const GetReportingLine = queryDescriptor({
  name: 'iam.GetReportingLine',
  input: z.object({ userId: uuid.optional(), staffMemberId: uuid.optional() }),
  output: z.object({ userId: uuid, staffMemberId: uuid.nullable(), managerUserIds: z.array(uuid), managerStaffMemberIds: z.array(uuid) }),
});

/**
 * `ListDeclaredConflicts` (10 §5.2; 18, 16, 19 — 35 R-085). Kinds only: the note text never leaves 10.
 * `userId` asks "what has this person declared", a subject (`practitionerId`, `subjectUserId`,
 * `subjectLabOrgId`) asks "who has declared a conflict about this subject". Only declarations still in force
 * (no later row ends them) are returned.
 */
export const ListDeclaredConflicts = queryDescriptor({
  name: 'iam.ListDeclaredConflicts',
  input: z.object({
    userId: uuid.optional(),
    practitionerId: uuid.optional(),
    subjectUserId: uuid.optional(),
    subjectLabOrgId: uuid.optional(),
  }),
  output: z.array(
    z.object({
      declarationId: uuid,
      /** The declarer. */
      userId: uuid,
      kind: z.enum(['personal', 'financial', 'employment', 'other']),
      subjectType: z.enum(['user', 'practitioner', 'lab_org']),
      subjectUserId: uuid.nullable(),
      subjectPractitionerId: uuid.nullable(),
      subjectLabOrgId: uuid.nullable(),
      declaredAt: z.string(),
    }),
  ),
});

/**
 * `RequireRecentMfa` (10 §5.2; 35 R-081): is this session's two-step check recent enough for a sensitive
 * action? `maxAgeSeconds` may only be **shorter** than `iam.step_up_max_age_seconds`; a longer value is
 * clamped. `ok: false` carries the step-up route the caller sends the person to.
 */
export const RequireRecentMfa = queryDescriptor({
  name: 'iam.RequireRecentMfa',
  input: z.object({ maxAgeSeconds: z.number().int().min(1).max(3600).optional() }),
  output: z.object({
    ok: z.boolean(),
    aal: z.enum(['aal1', 'aal2']),
    verifiedAt: z.string().nullable(),
    maxAgeSeconds: z.number().int().positive(),
    stepUpPath: z.string(),
  }),
});
