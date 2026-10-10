import type { Metadata } from 'next';
import { GetLabAccessSettings, GetRolesMatrix, ListLabMembers, ListStaffWithTenantAccess } from '@pantheons/contracts/iam';
import { Banner, Button, Card, Checkbox, ChoiceGroup, EmptyState, Field, Input, Link, PageHeader, Radio, Select, StatusChip, Table, Td, Textarea, Th, formatDate, type StatusTone } from '@pantheons/ui';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { LabSurfaceShell } from '@/shells/surface-shells';
import {
  changeLabMemberRoleAction,
  configureSsoAction,
  disableSsoAction,
  inviteLabMemberAction,
  reinstateLabMemberAction,
  removeLabMemberAction,
  resendLabInvitationAction,
  revokeLabInvitationAction,
  setLabAccessPolicyAction,
  setSsoEnforcementAction,
  suspendLabMemberAction,
  verifySsoDomainAction,
} from '../../_iam/_actions';
import { t, tDynamic, tError } from '../../_iam/messages';

/**
 * L-21 Access control, `/settings/members` on the labs host (10 §3.4–§3.6, §4.4, §9; blueprint L-21).
 *
 * The page a lab admin uses to add a colleague, and the page that has to be honest about three things:
 *
 *   · **the last admin cannot be removed** (I-10-08). Said on the page, enforced by a domain check and by a
 *     database trigger, so an admin never discovers it by locking their own organisation out.
 *   · **requiring single sign-on cannot lock you out** (I-10-17). The toggle explains that we need an admin
 *     to have signed in through the identity provider first, and refuses with `IAM.SSO_UNTESTED` otherwise.
 *   · **our own staff are listed** (D-82, C16). A lab reads, by name, which Pantheons AI staff can reach its
 *     data, under which role and until when — the same facts the audit log shows, without asking us.
 *
 * The roles matrix is rendered from `iam.GetRolesMatrix`, i.e. from the seeded catalogue the database
 * enforces, never from hand-written copy: a matrix that drifts from the permissions is worse than none.
 *
 * Every control is a plain `<form action>` on a Server Component, so the page works with JavaScript off.
 */
export const pageId = 'L-21';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('L-21.header.title') };

const PATH = '/settings/members';
const STATUS_TONE: Readonly<Record<string, StatusTone>> = { active: 'standing', invited: 'notice', suspended: 'review', removed: 'restricted' };
const SSO_TONE: Readonly<Record<string, StatusTone>> = { draft: 'notice', verifying: 'notice', active: 'standing', disabled: 'restricted' };
const NOTICES = ['invited', 'invited_not_sent', 'resent', 'revoked', 'role_changed', 'suspended', 'reinstated', 'removed', 'policy', 'sso_configured', 'sso_verified', 'sso_enforced', 'sso_relaxed', 'sso_disabled'] as const;
/** The proof window `iam.SetSsoEnforcement` applies before it will let a tenant require single sign-on. */
const ENFORCEMENT_PROOF_HOURS = 24;

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { actor } = await requireActor(PATH);
  const sp = await searchParams;
  const noticeRaw = typeof sp['notice'] === 'string' ? sp['notice'] : null;
  const notice = NOTICES.find((n) => n === noticeRaw) ?? null;
  const error = typeof sp['error'] === 'string' ? sp['error'] : null;
  const labOrgId = actor.labOrgId;

  const [membersResult, settingsResult, rolesResult, staffResult] = await Promise.all([
    labOrgId === undefined ? null : runQuery(ListLabMembers, actor, { labOrgId }),
    labOrgId === undefined ? null : runQuery(GetLabAccessSettings, actor, { labOrgId }),
    runQuery(GetRolesMatrix, actor, { actorKind: 'lab_member' }),
    labOrgId === undefined ? null : runQuery(ListStaffWithTenantAccess, actor, { labOrgId, limit: 50 }),
  ]);

  const members = membersResult !== null && membersResult.ok ? membersResult.value.members : [];
  const invitations = membersResult !== null && membersResult.ok ? membersResult.value.invitations.filter((i) => i.status === 'pending') : [];
  const settings = settingsResult !== null && settingsResult.ok ? settingsResult.value : null;
  const roles = rolesResult.ok ? rolesResult.value.roles : [];
  const staff = staffResult !== null && staffResult.ok ? staffResult.value.staff : [];
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });
  const title = t('L-21.header.title');

  const roleName = (code: string) => roles.find((r) => r.roleCode === code)?.roleName ?? code;
  const roleOptions = roles.map((r) => ({ value: r.roleCode, label: r.roleName }));

  /**
   * Whether this session may change access. The settings query needs `org:configure`, so a refusal there is
   * the honest signal that the person cannot act — better than showing forms that refuse on submit.
   *
   * But "cannot act" has two very different causes, and saying the wrong one sends the person to the wrong
   * place. `app.has_lab_permission` returns false for **every** permission of a role that requires two-step
   * sign-in while the session is still `aal1` (35 R-086), so a genuine admin on a fresh email-link session
   * sees exactly what someone with no permission sees. Telling them "ask one of your admins" when they *are*
   * the admin is both wrong and a dead end. The session's own membership row is visible to its owner even at
   * `aal1`, so the role is known, and the roles matrix says whether that role requires the step-up.
   */
  const myMembership = members.find((m) => m.userId === actor.userId) ?? null;
  const myRole = myMembership === null ? null : (roles.find((r) => r.roleCode === myMembership.roleCode) ?? null);
  const mayConfigure = settingsResult !== null && settingsResult.ok;
  const needsStepUp = !mayConfigure && actor.aal !== 'aal2' && myRole?.requiresMfa === true;
  const guestMaxDays = settings?.policy.guestMaxDays ?? settings?.policy.defaultGuestMaxDays ?? 0;

  return (
    <LabSurfaceShell title={title} currentHref={PATH}>
      <PageHeader title={title} lede={t('L-21.header.lede')} />

      {notice === null ? null : (
        <Banner tone={notice === 'invited_not_sent' ? 'review' : 'standing'} live="polite">
          {tDynamic(`L-21.notice.${notice}`, 'L-21.notice.invited')}
        </Banner>
      )}
      {error === null ? null : <Banner tone="restricted">{tError(error)}</Banner>}
      {membersResult !== null && !membersResult.ok ? <Banner tone="notice">{tError(membersResult.error.code)}</Banner> : null}
      {mayConfigure ? null : needsStepUp ? (
        <Banner tone="review" title={t('L-21.stepUp.title')} action={<Link href="/auth/mfa">{t('L-21.stepUp.action')}</Link>}>
          {t('L-21.stepUp')}
        </Banner>
      ) : (
        <Banner tone="info" title={t('L-21.readOnly.title')}>{t('L-21.readOnly')}</Banner>
      )}
      {/* A refusal that is neither of those is said out loud rather than rendered as an absent card. */}
      {mayConfigure || needsStepUp || settingsResult === null || settingsResult.ok ? null : (
        <Banner tone="notice">{t('L-21.settingsUnavailable')}</Banner>
      )}

      {/* I-10-08 stated on the page, not only enforced in the database. */}
      <Banner tone="info" title={t('L-21.lastAdmin.title')}>{t('L-21.lastAdmin')}</Banner>

      <Card title={t('L-21.members.title')} headingLevel={2}>
        {members.length === 0 ? (
          <EmptyState title={t('L-21.members.empty.title')}>{t('L-21.members.empty')}</EmptyState>
        ) : (
          <Table caption={t('L-21.members.table')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('L-21.members.who')}</Th>
                <Th>{t('L-21.members.role')}</Th>
                <Th>{t('L-21.members.projects')}</Th>
                <Th>{t('L-21.members.joined')}</Th>
                <Th>{t('L-21.members.lastActive')}</Th>
                <Th>{t('L-21.members.status')}</Th>
                <Th>{t('L-21.members.actions')}</Th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.membershipId}>
                  {/* The masked address the person was invited at: without it, Suspend and Remove act on an
                      unnamed row, which is not a control anyone should be asked to use. */}
                  <Th scope="row">{member.emailMasked ?? t('L-21.members.who.unknown')}</Th>
                  <Td>
                    {member.roleName}
                    {member.expiresAt === null ? null : <p>{t('L-21.members.expires', { date: when(member.expiresAt) })}</p>}
                  </Td>
                  <Td>{member.projectScope === 'all' ? t('L-21.members.projects.all') : t('L-21.members.projects.selected', { count: member.projectIds.length })}</Td>
                  <Td>{member.joinedAt === null ? '—' : when(member.joinedAt)}</Td>
                  <Td>{member.lastActiveAt === null ? '—' : when(member.lastActiveAt)}</Td>
                  <Td>
                    <StatusChip tone={STATUS_TONE[member.status] ?? 'notice'}>{tDynamic(`L-21.status.${member.status}`, 'L-21.status.active')}</StatusChip>
                  </Td>
                  <Td>
                    {!mayConfigure ? (
                      '—'
                    ) : (
                      <>
                        <form action={changeLabMemberRoleAction}>
                          <input type="hidden" name="membershipId" value={member.membershipId} />
                          <input type="hidden" name="lockVersion" value={member.lockVersion} />
                          <Field label={t('L-21.role.title')}>
                            <Select name="roleCode" defaultValue={member.roleCode} options={roleOptions} />
                          </Field>
                          <Button type="submit" variant="tertiary" size="sm">
                            {t('L-21.role.submit')}
                          </Button>
                        </form>
                        {member.status === 'suspended' ? (
                          <form action={reinstateLabMemberAction}>
                            <input type="hidden" name="membershipId" value={member.membershipId} />
                            <input type="hidden" name="lockVersion" value={member.lockVersion} />
                            <Button type="submit" variant="tertiary" size="sm">
                              {t('L-21.reinstate')}
                            </Button>
                          </form>
                        ) : (
                          <form action={suspendLabMemberAction}>
                            <input type="hidden" name="membershipId" value={member.membershipId} />
                            <input type="hidden" name="lockVersion" value={member.lockVersion} />
                            <Button type="submit" variant="tertiary" size="sm">
                              {t('L-21.suspend')}
                            </Button>
                          </form>
                        )}
                        <form action={removeLabMemberAction}>
                          <input type="hidden" name="membershipId" value={member.membershipId} />
                          <input type="hidden" name="lockVersion" value={member.lockVersion} />
                          {/* Removing a person does not silently stop a pipeline their key runs (L-17). */}
                          <Checkbox name="revokeKeys" label={t('L-21.remove.revokeKeys')} />
                          <Button type="submit" variant="tertiary" size="sm">
                            {t('L-21.remove')}
                          </Button>
                        </form>
                      </>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      <Card title={t('L-21.invitations.title')} headingLevel={2}>
        {invitations.length === 0 ? (
          <EmptyState title={t('L-21.invitations.empty')} />
        ) : (
          <Table caption={t('L-21.invitations.table')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('L-21.invitations.email')}</Th>
                <Th>{t('L-21.members.role')}</Th>
                <Th>{t('L-21.invite.kind.label')}</Th>
                <Th>{t('L-21.invitations.expires')}</Th>
                <Th>{t('L-21.members.actions')}</Th>
              </tr>
            </thead>
            <tbody>
              {invitations.map((invitation) => (
                <tr key={invitation.invitationId}>
                  <Td>{invitation.emailMasked}</Td>
                  <Td>{roleName(invitation.roleCode)}</Td>
                  <Td>{tDynamic(`L-21.invitations.kind.${invitation.kind}`, 'L-21.invitations.kind.member')}</Td>
                  <Td>
                    {when(invitation.expiresAt)}
                    <p>{t('L-21.invitations.sends', { count: invitation.sendCount })}</p>
                  </Td>
                  <Td>
                    {!mayConfigure ? (
                      '—'
                    ) : (
                      <>
                        <form action={resendLabInvitationAction}>
                          <input type="hidden" name="invitationId" value={invitation.invitationId} />
                          <Button type="submit" variant="tertiary" size="sm">
                            {t('L-21.resend')}
                          </Button>
                        </form>
                        <form action={revokeLabInvitationAction}>
                          <input type="hidden" name="invitationId" value={invitation.invitationId} />
                          <Button type="submit" variant="tertiary" size="sm">
                            {t('L-21.revoke')}
                          </Button>
                        </form>
                      </>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <p>{t('L-21.resend.hint')}</p>
      </Card>

      {!mayConfigure ? null : (
        <Card title={t('L-21.invite.title')} headingLevel={2}>
          <form action={inviteLabMemberAction}>
            <Field label={t('L-21.invite.email.label')} hint={t('L-21.invite.email.hint')} required>
              <Input name="email" type="email" autoComplete="off" required />
            </Field>
            <Field label={t('L-21.invite.role.label')} hint={t('L-21.invite.role.hint')} required>
              <Select name="roleCode" required placeholder="" options={roleOptions} />
            </Field>
            <ChoiceGroup legend={t('L-21.invite.kind.label')} required>
              <Radio name="kind" value="member" label={t('L-21.invite.kind.member')} defaultChecked />
              <Radio name="kind" value="guest" label={t('L-21.invite.kind.guest')} />
            </ChoiceGroup>
            <Field label={t('L-21.invite.expires.label')} hint={t('L-21.invite.expires.hint', { max: guestMaxDays })} showOptional>
              <Input name="expiresAt" type="date" />
            </Field>
            <Button type="submit">{t('L-21.invite.submit')}</Button>
          </form>
        </Card>
      )}

      {settings === null ? null : (
        <Card title={t('L-21.policy.title')} headingLevel={2}>
          <p>{t('L-21.policy.lede')}</p>
          {/* Email-link sign-in is not a control here: it is turned off and on by enforcing single sign-on. */}
          <p>{settings.policy.allowEmailLink ? t('L-21.policy.emailLink.on') : t('L-21.policy.emailLink.off')}</p>
          <form action={setLabAccessPolicyAction}>
            <Checkbox name="allowGoogle" label={t('L-21.policy.allowGoogle.label')} defaultChecked={settings.policy.allowGoogle} />
            <Checkbox
              name="mfaRequiredAll"
              label={t('L-21.policy.mfaRequiredAll.label')}
              hint={t('L-21.policy.mfaRequiredAll.hint')}
              defaultChecked={settings.policy.mfaRequiredAll}
            />
            <Field label={t('L-21.policy.sessionMaxHours.label')} hint={t('L-21.policy.sessionMaxHours.hint', { default: settings.policy.defaultSessionMaxHours })} showOptional>
              <Input name="sessionMaxHours" type="number" min={1} max={720} defaultValue={settings.policy.sessionMaxHours ?? ''} />
            </Field>
            <Field label={t('L-21.policy.guestMaxDays.label')} hint={t('L-21.policy.guestMaxDays.hint', { default: settings.policy.defaultGuestMaxDays })} showOptional>
              <Input name="guestMaxDays" type="number" min={1} max={90} defaultValue={settings.policy.guestMaxDays ?? ''} />
            </Field>
            <Button type="submit">{t('L-21.policy.submit')}</Button>
          </form>
          <p>{t('L-21.policy.mfaFromNextSignIn')}</p>
        </Card>
      )}

      {settings === null ? null : (
        <Card title={t('L-21.sso.title')} headingLevel={2}>
          {settings.ssoAvailable ? null : (
            <Banner tone="info" title={t('L-21.sso.unavailable.title')}>{t('L-21.sso.unavailable')}</Banner>
          )}
          {settings.sso.length === 0 ? (
            <EmptyState title={t('L-21.sso.empty.title')}>{t('L-21.sso.empty')}</EmptyState>
          ) : (
            settings.sso.map((connection) => (
              <section key={connection.ssoConnectionId}>
                <p>
                  {connection.idpDisplayName} ·{' '}
                  <StatusChip tone={SSO_TONE[connection.status] ?? 'notice'}>
                    {tDynamic(`L-21.sso.state.${connection.status}`, 'L-21.sso.state.draft')}
                  </StatusChip>
                </p>
                {connection.lastErrorCode === null ? null : <Banner tone="review">{t('L-21.sso.idpError', { code: connection.lastErrorCode })}</Banner>}
                <Table caption={t('L-21.sso.domains.title')} density="compact">
                  <thead>
                    <tr>
                      <Th>{t('L-21.sso.domain')}</Th>
                      <Th>{t('L-21.sso.record')}</Th>
                      <Th>{t('L-21.members.status')}</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {connection.domains.map((domain) => (
                      <tr key={domain.ssoConnectionDomainId}>
                        <Td>{domain.domain}</Td>
                        <Td>
                          <code>{domain.record}</code>
                        </Td>
                        <Td>
                          {domain.verifiedAt === null ? t('L-21.sso.unverified') : t('L-21.sso.verified', { date: when(domain.verifiedAt) })}
                          {domain.verifiedAt !== null || !mayConfigure ? null : (
                            <form action={verifySsoDomainAction}>
                              <input type="hidden" name="domainId" value={domain.ssoConnectionDomainId} />
                              <input type="hidden" name="domain" value={domain.domain} />
                              {/* The token the page showed, so the lookup checks what the tenant was given. */}
                              <input type="hidden" name="verificationToken" value={domain.record.split('=').pop() ?? ''} />
                              <Button type="submit" variant="tertiary" size="sm">
                                {t('L-21.sso.check')}
                              </Button>
                            </form>
                          )}
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
                {!mayConfigure ? null : (
                  <>
                    <p>{t('L-21.sso.enforce.hint', { hours: ENFORCEMENT_PROOF_HOURS })}</p>
                    <form action={setSsoEnforcementAction}>
                      <input type="hidden" name="ssoConnectionId" value={connection.ssoConnectionId} />
                      <input type="hidden" name="enforced" value={connection.isEnforced ? 'false' : 'true'} />
                      <Button type="submit" variant="tertiary" size="sm">
                        {connection.isEnforced ? t('L-21.sso.relax') : t('L-21.sso.enforce')}
                      </Button>
                    </form>
                    {connection.status === 'disabled' ? null : (
                      <form action={disableSsoAction}>
                        <input type="hidden" name="ssoConnectionId" value={connection.ssoConnectionId} />
                        <Button type="submit" variant="tertiary" size="sm">
                          {t('L-21.sso.disable')}
                        </Button>
                      </form>
                    )}
                  </>
                )}
              </section>
            ))
          )}
          {!mayConfigure || !settings.ssoAvailable ? null : (
            <form action={configureSsoAction}>
              <Field label={t('L-21.sso.protocol.label')} required>
                <Select
                  name="protocol"
                  required
                  options={[
                    { value: 'saml', label: t('L-21.sso.protocol.saml') },
                    { value: 'oidc', label: t('L-21.sso.protocol.oidc') },
                  ]}
                />
              </Field>
              <Field label={t('L-21.sso.idpName.label')} hint={t('L-21.sso.idpName.hint')} required>
                <Input name="idpDisplayName" maxLength={80} required />
              </Field>
              <Field label={t('L-21.sso.domains.label')} hint={t('L-21.sso.domains.hint')} required>
                <Textarea name="domains" rows={3} required />
              </Field>
              <Field label={t('L-21.sso.jitRole.label')} showOptional>
                <Select name="jitRoleCode" placeholder="" options={roleOptions} />
              </Field>
              <Button type="submit">{t('L-21.sso.submit')}</Button>
            </form>
          )}
        </Card>
      )}

      {/* The matrix comes from the seeded catalogue, so what it shows is what the database enforces. */}
      <Card title={t('L-21.roles.title')} headingLevel={2}>
        {roles.length === 0 ? (
          <EmptyState title={t('L-21.roles.title')} />
        ) : (
          <Table caption={t('L-21.roles.table')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('L-21.roles.role')}</Th>
                <Th>{t('L-21.roles.mfa')}</Th>
                <Th>{t('L-21.roles.permissions')}</Th>
              </tr>
            </thead>
            <tbody>
              {roles.map((role) => (
                <tr key={role.roleCode}>
                  <Th scope="row">
                    {role.roleName}
                    <p>{role.description}</p>
                  </Th>
                  <Td>{role.requiresMfa ? t('L-21.roles.mfa.required') : t('L-21.roles.mfa.optional')}</Td>
                  <Td>{role.permissions.join(', ')}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        <p>{t('L-21.roles.contentNote')}</p>
      </Card>

      {/* D-82: a lab reads which of our staff can reach its data, by name, without asking us (C16). */}
      <Card title={t('L-21.staff.title')} headingLevel={2}>
        <p>{t('L-21.staff.lede')}</p>
        {staff.length === 0 ? (
          <EmptyState title={t('L-21.staff.empty')} />
        ) : (
          <Table caption={t('L-21.staff.table')} captionHidden density="compact">
            <thead>
              <tr>
                <Th>{t('L-21.staff.name')}</Th>
                <Th>{t('L-21.staff.team')}</Th>
                <Th>{t('L-21.staff.role')}</Th>
                <Th>{t('L-21.staff.from')}</Th>
                <Th>{t('L-21.staff.until')}</Th>
                <Th>{t('L-21.staff.ref')}</Th>
              </tr>
            </thead>
            <tbody>
              {staff.map((person, index) => (
                <tr key={`${person.displayName}-${index}`}>
                  <Td>
                    {person.displayName}
                    {person.isExternal ? <p>{t('L-21.staff.external')}</p> : null}
                    {person.isBreakGlass ? <p>{t('L-21.staff.breakGlass')}</p> : null}
                  </Td>
                  <Td>{person.team}</Td>
                  <Td>{person.roleName}</Td>
                  <Td>{when(person.startsAt)}</Td>
                  <Td>{when(person.expiresAt)}</Td>
                  <Td>{person.justificationRef ?? '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </LabSurfaceShell>
  );
}
