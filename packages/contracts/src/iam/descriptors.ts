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
