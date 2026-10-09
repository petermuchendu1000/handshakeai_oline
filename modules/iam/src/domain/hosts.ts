/**
 * Host → actor kind (00 §5.1: "The host decides the actor kind": app. → practitioner, labs. → lab member,
 * ops. → staff) and the default landing page after sign-in (S §A flow position). Pure.
 */
export const SIGN_IN_HOSTS = ['app', 'labs', 'ops'] as const;
export type SignInHost = (typeof SIGN_IN_HOSTS)[number];
export type HostActorKind = 'practitioner' | 'lab_member' | 'staff';

export const ACTOR_KIND_FOR_HOST: Readonly<Record<SignInHost, HostActorKind>> = {
  app: 'practitioner',
  labs: 'lab_member',
  ops: 'staff',
};

/** E-15 Home for practitioners, L-01 for lab users, A-01 for staff (S §A). */
export const LANDING_PATH: Readonly<Record<SignInHost, string>> = {
  app: '/home',
  labs: '/',
  ops: '/',
};

export function isSignInHost(value: unknown): value is SignInHost {
  return typeof value === 'string' && (SIGN_IN_HOSTS as readonly string[]).includes(value);
}
