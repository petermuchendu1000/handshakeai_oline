/**
 * Typed query descriptors for module 10 (33 §2.4 step 1), hand-written beside the generated names. Other modules
 * and the web app call IAM queries through these (`ctx.query(GetActorContext, tx, input)`); IAM registers the
 * implementations (`defineQuery(descriptor, …)` in `modules/iam/src/queries/`).
 */
import { instantSchema, queryDescriptor, timeZoneOrUtcSchema } from '@pantheons/kernel';
import { z } from 'zod';

/**
 * A time zone in a query **output** coerces to UTC rather than refusing (`timeZoneOrUtcSchema`), the opposite of
 * the rule a chosen input gets. See ADR-0037. `executeQuery` returns `output.data`, so the coercion is what the
 * reader is handed and no renderer can be passed a zone `Intl.DateTimeFormat` throws on; a refusal would instead
 * fail the whole query for a reader that did not write the row and cannot fix it, over one stored string that
 * only decides how a date reads. The owning module refuses a bad zone at the write.
 */
const timeZone = timeZoneOrUtcSchema;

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
      timeZone,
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
      timeZone,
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
 *
 * **Every separation-of-duties input is optional in the schema and mandatory in practice.** Omitting one
 * does not widen the list safely — it removes an exclusion, so the query happily returns the very person the
 * caller must not pick, and nothing raises. A caller that is choosing a *reviewer, approver, assignee or
 * advocate* must pass the subject it is choosing for (`subjectUserId` / `subjectPractitionerId` / `labOrgId`)
 * and everyone already involved (`excludeUserIds`, and `excludeTeams` where a whole team is conflicted).
 * A caller that is only routing an alert to whoever holds a permission may pass none of them.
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
        /** Last seen on the labs host, or null when they have never signed in (L-21 "Last active"). */
        lastActiveAt: z.string().nullable(),
        /**
         * The masked address this person was invited at, so an admin can tell two colleagues holding the
         * same role apart before suspending one of them. Null for a membership that arrived without an
         * invitation (the first admin, a just-in-time SSO member): 10 will not guess at an identity.
         */
        emailMasked: z.string().nullable(),
        /** Optimistic-concurrency key: L-21's role, suspend, reinstate and remove controls pass it back. */
        lockVersion: z.number().int().nonnegative(),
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

// =============================================================================================================
// The page queries of the rest of module 10 (10 §5.2, §9): E-09 and E-50 contact points, E-49 privacy and
// data export, E-51 deletion, E-55 conflicts, A-29 staff access.
// =============================================================================================================

/**
 * `CheckPermission` (10 §5.2): "may this actor do this, and if not, what is missing?"
 *
 * Called by other modules' `authorize` predicates and by pages deciding whether to offer a control. `allowed`
 * is the answer `app.staff_can` / `app.has_lab_permission` gives, so it can never disagree with the RLS policy
 * that will decide the write; `missing` is the one requirement a caller can act on.
 *
 * It answers with booleans and one enum about the **caller's own** access, never with role codes, grant ids,
 * scope lists or anything about another person (principle 4): a consumer that needs one field is given one
 * field.
 */
export const CheckPermission = queryDescriptor({
  name: 'iam.CheckPermission',
  input: z.object({
    permission: z.string().min(1).max(64),
    /** The tenant the question is about: required for a lab permission, optional for a staff one. */
    labOrgId: uuid.optional(),
    fieldId: uuid.optional(),
    projectId: uuid.optional(),
  }),
  output: z.object({
    allowed: z.boolean(),
    /** `none` when allowed. Otherwise the requirement to act on; `aal2` is the only one the person can close. */
    missing: z.enum(['none', 'not_signed_in', 'wrong_actor_kind', 'permission', 'client_scope', 'field_scope', 'project_scope', 'wrong_tenant', 'aal2']),
    /** Where to send someone whose only gap is the second step (S-04); null for every other answer. */
    stepUpPath: z.string().nullable(),
  }),
});

/** `ListContactPoints` (10 §9 E-09/E-50 "contact point state"): the owner's own, always masked. */
export const ListContactPoints = queryDescriptor({
  name: 'iam.ListContactPoints',
  input: z.object({}),
  output: z.object({
    points: z.array(
      z.object({
        contactPointId: uuid,
        kind: z.enum(['email', 'phone']),
        /** `a••••@example.org` or `+44 •••• ••1234`: a list never carries a full address or number. */
        valueMasked: z.string(),
        phoneChannel: z.enum(['sms', 'whatsapp']).nullable(),
        isPrimary: z.boolean(),
        status: z.enum(['unverified', 'verified', 'removed', 'erased']),
        isBouncing: z.boolean(),
        verifiedAt: z.string().nullable(),
        consentSecurityMessages: z.boolean(),
        consentAlerts: z.boolean(),
      }),
    ),
    /** False until an SMS or WhatsApp provider is contracted (flag `iam.phone_verification`, D-52). */
    phoneVerificationAvailable: z.boolean(),
  }),
});

/** `GetDataExportStatus` (10 §5.2; E-49). */
export const GetDataExportStatus = queryDescriptor({
  name: 'iam.GetDataExportStatus',
  input: z.object({}),
  output: z.object({
    request: z
      .object({
        requestId: uuid,
        status: z.enum(['requested', 'preparing', 'ready', 'expired', 'failed']),
        requestedAt: z.string(),
        dueAt: z.string(),
        readyAt: z.string().nullable(),
        linkExpiresAt: z.string().nullable(),
        fileSha256: z.string().nullable(),
        downloadCount: z.number().int().nonnegative(),
        /** True once `due_at` has passed with nothing ready: E-49 says so instead of extending silently. */
        overdue: z.boolean(),
      })
      .nullable(),
    dueHours: z.number().int().positive(),
    minIntervalHours: z.number().int().positive(),
    canRequest: z.boolean(),
  }),
});

/** `GetAccountClosureStatus` (10 §5.2; E-51 and every page's banner). */
export const GetAccountClosureStatus = queryDescriptor({
  name: 'iam.GetAccountClosureStatus',
  input: z.object({}),
  output: z.object({
    closure: z
      .object({
        closureId: uuid,
        status: z.enum(['blocked', 'scheduled', 'executing', 'erasing', 'closed', 'cancelled']),
        requestedAt: z.string(),
        coolingOffEndsAt: z.string(),
        /** `ClosureBlockersV1`: facts with amounts and dates, never opinions (`35` R-114). */
        blockers: z.array(z.record(z.string(), z.unknown())),
        lastCheckedAt: z.string(),
        deletionReceiptRef: z.string().nullable(),
        /** Per-category receipts as the erasers report them (D-08). */
        receipts: z.array(z.object({ module: z.string(), ref: z.string(), status: z.enum(['executed', 'held']), executedAt: z.string() })),
        outstandingErasers: z.array(z.string()),
      })
      .nullable(),
    coolingOffDays: z.number().int().positive(),
    /** True while the person may still start a deletion (no open closure, account not already deleted). */
    canSchedule: z.boolean(),
  }),
});

/** `GetPrivacyOverview` (10 §5.2; E-49). Composite: 26's retention schedule and receipts plus 10's own state. */
export const GetPrivacyOverview = queryDescriptor({
  name: 'iam.GetPrivacyOverview',
  input: z.object({}),
  output: z.object({
    retention: z.array(z.object({ categoryCode: z.string(), name: z.string(), period: z.string(), basis: z.string().nullable() })),
    receipts: z.array(z.object({ ref: z.string(), module: z.string(), status: z.enum(['executed', 'held']), executedAt: z.string(), categoryCode: z.string().nullable() })),
    contactPointCount: z.number().int().nonnegative(),
    activeSessionCount: z.number().int().nonnegative(),
    hasPractitionerRecord: z.boolean(),
  }),
});

/** `GetSecurityEvents` (10 §5.2; E-50 "Recent security events", read from 26's audit trail). */
export const GetSecurityEvents = queryDescriptor({
  name: 'iam.GetSecurityEvents',
  input: z.object({ limit: z.number().int().min(1).max(50).default(50) }),
  output: z.object({
    events: z.array(
      z.object({
        at: z.string(),
        action: z.string(),
        objectType: z.string(),
        /** Where it happened, city level only; the IP is never stored (10 §2.2). */
        cityRegion: z.string().nullable(),
        deviceLabel: z.string().nullable(),
        detail: z.string().nullable(),
      }),
    ),
  }),
});

/** `ListOwnConflictDeclarations` (10 §9 E-55/A-29): the declarer's own, with the note only they ever see. */
export const ListOwnConflictDeclarations = queryDescriptor({
  name: 'iam.ListOwnConflictDeclarations',
  input: z.object({ limit: z.number().int().min(1).max(200).default(50) }),
  output: z.object({
    declarations: z.array(
      z.object({
        declarationId: uuid,
        subjectType: z.enum(['user', 'practitioner', 'lab_org']),
        subjectId: uuid,
        kind: z.enum(['personal', 'financial', 'employment', 'other']),
        note: z.string().nullable(),
        declaredAt: z.string(),
        inForce: z.boolean(),
      }),
    ),
  }),
});

/** `ListAccessRequests` (10 §5.2; A-29 Requests tab and the A-01 count). */
export const ListAccessRequests = queryDescriptor({
  name: 'iam.ListAccessRequests',
  input: z.object({ limit: z.number().int().min(1).max(200).default(50) }),
  output: z.object({
    requests: z.array(
      z.object({
        requestId: uuid,
        requesterStaffMemberId: uuid,
        requesterName: z.string().nullable(),
        roleCode: z.string(),
        roleName: z.string(),
        clientScope: z.enum(['all', 'listed']),
        clientCount: z.number().int().nonnegative(),
        fieldScope: z.enum(['all', 'listed']),
        requestedDays: z.number().int().positive(),
        justification: z.string(),
        justificationRef: z.string().nullable(),
        status: z.enum(['requested', 'awaiting_second_approval', 'approved', 'denied', 'withdrawn', 'expired']),
        firstApproverName: z.string().nullable(),
        needsTwoPeople: z.boolean(),
        expiresAt: z.string(),
      }),
    ),
  }),
});

/** `GetAccessReview` (10 §5.2; A-29 Reviews tab). */
export const GetAccessReview = queryDescriptor({
  name: 'iam.GetAccessReview',
  input: z.object({ periodLabel: z.string().regex(/^\d{4}-Q[1-4]$/).optional() }),
  output: z.object({
    reviews: z.array(
      z.object({
        accessReviewId: uuid,
        periodLabel: z.string(),
        openedAt: z.string(),
        dueAt: z.string(),
        status: z.enum(['open', 'closed']),
        total: z.number().int().nonnegative(),
        pending: z.number().int().nonnegative(),
        confirmed: z.number().int().nonnegative(),
        revoked: z.number().int().nonnegative(),
        lapsed: z.number().int().nonnegative(),
      }),
    ),
    myItems: z.array(
      z.object({
        itemId: uuid,
        accessGrantId: uuid,
        granteeName: z.string().nullable(),
        roleCode: z.string(),
        expiresAt: z.string(),
        outcome: z.enum(['pending', 'confirmed', 'revoked', 'lapsed']),
        dueAt: z.string(),
      }),
    ),
  }),
});

/**
 * `GetRecoveryStatus` (10 §4.11; A-21 "release the lock", called by 19's ops console).
 *
 * After a protective lock is reviewed, the reviewer records what the person must do before they are back in
 * (`iam.RecordProtectiveLockRequirements`: re-enrol MFA, re-verify a contact point, confirm a payout method).
 * This query answers, for the release panel, **what was required and what 10 can confirm has been done**.
 *
 * `met` is deliberately three-valued. 10 owns the MFA fact and the contact-point fact and answers those
 * truthfully; the payout-method confirmation belongs to 17, so 10 answers `null` — "not confirmed here" —
 * rather than `false`, which would read as "they have not done it", or `true`, which would release a lock on
 * a fact nobody checked. `outstanding` is the fail-closed reading the panel should gate on: a requirement
 * that was set and is not positively confirmed is outstanding (G8).
 */
export const GetRecoveryStatus = queryDescriptor({
  name: 'iam.GetRecoveryStatus',
  input: z.object({
    userId: uuid.optional(),
    practitionerId: uuid.optional(),
    /**
     * Only count a step done **after** this instant — the moment the lock was applied. Without it an
     * authenticator the attacker enrolled before the takeover was noticed would read as "MFA re-enrolled",
     * and the lock would release on the attacker's own factor. Omitted means "ever", which is weaker, so
     * callers releasing a lock always pass the lock's `applied_at`.
     */
    since: instant.optional(),
  }),
  output: z.object({
    userId: uuid,
    /** The lock the requirements belong to; null when the account is not under a protective lock. */
    lockId: uuid.nullable(),
    locked: z.boolean(),
    requirements: z.object({ mfaReenrol: z.boolean(), reverifyContactPoints: z.boolean(), confirmPayoutMethod: z.boolean() }),
    /** `null` means 10 cannot confirm this one; it never means "no". */
    met: z.object({ mfaReenrol: z.boolean().nullable(), reverifyContactPoints: z.boolean().nullable(), confirmPayoutMethod: z.boolean().nullable() }),
    /** Requirements set and not positively confirmed. Empty means every requirement 10 was given is met. */
    outstanding: z.array(z.enum(['mfa_reenrol', 'reverify_contact_points', 'confirm_payout_method'])),
  }),
});

/** `GetRolesMatrix` (10 §5.2; L-21 and A-29 render it from the catalogue, never from hand-written copy). */
export const GetRolesMatrix = queryDescriptor({
  name: 'iam.GetRolesMatrix',
  input: z.object({ actorKind: z.enum(['lab_member', 'staff']) }),
  output: z.object({
    roles: z.array(
      z.object({
        roleCode: z.string(),
        roleName: z.string(),
        description: z.string(),
        requiresMfa: z.boolean(),
        isTwoPersonGrant: z.boolean(),
        permissions: z.array(z.string()),
      }),
    ),
    permissions: z.array(z.string()),
  }),
});

/** `ExportPractitionerData` (10 §5.2, `34` §9.4): IAM's part of the E-49 archive. System only. */
export const ExportPractitionerData = queryDescriptor({
  name: 'iam.ExportPractitionerData',
  input: z.object({ practitionerId: uuid }),
  output: z.object({
    module: z.literal('iam'),
    schemaVersion: z.literal(1),
    /** JSON parts; file ids are listed separately so the archiver can fetch them (`34` §9.4). */
    parts: z.record(z.string(), z.unknown()),
    fileIds: z.array(uuid),
  }),
});

// =============================================================================================================
// L-17 (API keys) and L-21 (access control): the lab-portal read models (10 §5.2, §9).
// =============================================================================================================

/** `ListApiKeys` (10 §5.2; L-17). Never the secret: it exists in clear only in the result of the call that made it. */
export const ListApiKeys = queryDescriptor({
  name: 'iam.ListApiKeys',
  input: z.object({ labOrgId: uuid, limit: z.number().int().min(1).max(200).default(50) }),
  output: z.object({
    keys: z.array(
      z.object({
        apiKeyId: uuid,
        name: z.string(),
        keyPrefix: z.string(),
        scopes: z.array(z.string()),
        projectScope: z.enum(['all', 'selected']),
        projectIds: z.array(uuid),
        createdByUserId: uuid,
        expiresAt: z.string(),
        status: z.enum(['active', 'revoked', 'expired']),
        /** Derived from the clock, so an expired key reads as expired before any job has run. */
        state: z.enum(['active', 'revoked', 'expired']),
        /** True within the L-17 notice window: "this key stops working on <date>". */
        expiringSoon: z.boolean(),
        lastUsedAt: z.string().nullable(),
        lastUsedIpRegion: z.string().nullable(),
        rotatedFromId: uuid.nullable(),
      }),
    ),
    /** False until the lab API is switched on (flag `iam.lab_api`; L-17 is v1). */
    apiAvailable: z.boolean(),
    expiryNoticeDays: z.number().int().positive(),
    maxExpiryDays: z.number().int().positive(),
    scopes: z.array(z.string()),
  }),
});

/** `GetLabAccessSettings` (10 §5.2; L-21, and the L-20 security line). */
export const GetLabAccessSettings = queryDescriptor({
  name: 'iam.GetLabAccessSettings',
  input: z.object({ labOrgId: uuid }),
  output: z.object({
    policy: z.object({
      allowEmailLink: z.boolean(),
      allowGoogle: z.boolean(),
      mfaRequiredAll: z.boolean(),
      sessionMaxHours: z.number().int().positive().nullable(),
      guestMaxDays: z.number().int().positive().nullable(),
      defaultSessionMaxHours: z.number().int().positive(),
      defaultGuestMaxDays: z.number().int().positive(),
    }),
    sso: z.array(
      z.object({
        ssoConnectionId: uuid,
        protocol: z.enum(['saml', 'oidc']),
        idpDisplayName: z.string(),
        status: z.enum(['draft', 'verifying', 'active', 'disabled']),
        isEnforced: z.boolean(),
        lastErrorCode: z.string().nullable(),
        domains: z.array(z.object({ ssoConnectionDomainId: uuid, domain: z.string(), verifiedAt: z.string().nullable(), record: z.string() })),
      }),
    ),
    /** False until lab SSO is switched on (flag `iam.lab_sso`; Supabase Pro, `02` row 6). */
    ssoAvailable: z.boolean(),
  }),
});

/**
 * `ListTenantsWithoutAdmin` (10 §4.4 item 1): tenants that have been provisioned but have nobody who can get
 * in — no active member and no invitation still pending. System only; the job that invites the first admin
 * reads it. A tenant that appears here cannot be used by the customer at all, so it is a defect, not a state.
 */
export const ListTenantsWithoutAdmin = queryDescriptor({
  name: 'iam.ListTenantsWithoutAdmin',
  input: z.object({ limit: z.number().int().min(1).max(200).default(50) }),
  output: z.object({ labOrgIds: z.array(uuid) }),
});

/** `ListStaffWithTenantAccess` (10 §5.2; L-19, L-21 — D-82: a lab sees which of our staff can reach its data). */
export const ListStaffWithTenantAccess = queryDescriptor({
  name: 'iam.ListStaffWithTenantAccess',
  input: z.object({ labOrgId: uuid, limit: z.number().int().min(1).max(200).default(50) }),
  output: z.object({
    staff: z.array(
      z.object({
        /** `pii:direct` by design: a lab is told who, by name, can reach its data (C16, D-82). */
        displayName: z.string(),
        team: z.string(),
        isExternal: z.boolean(),
        roleCode: z.string(),
        roleName: z.string(),
        startsAt: z.string(),
        expiresAt: z.string(),
        isBreakGlass: z.boolean(),
        /** The ticket or project reference the grant was justified by; never the staff-written text. */
        justificationRef: z.string().nullable(),
      }),
    ),
  }),
});
