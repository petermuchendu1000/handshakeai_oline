/**
 * Module 10's section of L-17 `/settings/api`: the API keys table, "Create key", "Rotate" and "Revoke"
 * (10 §3.10, §4.6, §9; blueprint L-17 layout items 1–2). 22 owns the webhook, catalogue and delivery sections
 * of the same page and renders this one component, so neither half has to know the other's data or copy.
 *
 * Two L-17 promises are visible rather than implied:
 *   · **every key expires.** The expiry column is never "never"; the create form has no "no expiry" option,
 *     and a key inside the notice window says so before it stops working rather than after.
 *   · **we cannot show a key twice.** The one-time panel says why: we hold a keyed hash, not the key.
 *
 * A revoked key keeps its row, greyed, because a lab doing its own security review needs to see that the key
 * existed and when it stopped (L-17 "Revoked: retained in table").
 */
import { GetRolesMatrix, ListApiKeys, ListLabMembers } from '@pantheons/contracts/iam';
import { Banner, Button, Card, EmptyState, Link, StatusChip, Table, Td, Th, formatDate, type StatusTone } from '@pantheons/ui';
import type { ActorContext } from '@pantheons/kernel';
import { runQuery } from '@/server/composition';
import { CreateApiKey, RotateApiKey, type ApiKeyLabels } from './CreateApiKey';
import { revokeApiKeyAction } from './_actions';
import { t, tDynamic, tError } from './messages';

const STATE_TONE: Readonly<Record<string, StatusTone>> = { active: 'standing', revoked: 'restricted', expired: 'notice' };

/** The expiry choices L-17 offers. 90 days is the default the module's parameter also uses. */
const EXPIRY_DAYS = [30, 60, 90, 180, 365] as const;

export async function ApiKeysSection({ actor, params }: { actor: ActorContext; params: Readonly<Record<string, string | string[] | undefined>> }) {
  const labOrgId = actor.labOrgId;
  const notice = typeof params['keyNotice'] === 'string' ? params['keyNotice'] : null;
  const errorCode = typeof params['keyError'] === 'string' ? params['keyError'] : null;
  const [result, membersResult, rolesResult] = await Promise.all([
    labOrgId === undefined ? null : runQuery(ListApiKeys, actor, { labOrgId, limit: 50 }),
    labOrgId === undefined ? null : runQuery(ListLabMembers, actor, { labOrgId }),
    runQuery(GetRolesMatrix, actor, { actorKind: 'lab_member' }),
  ]);
  const data = result !== null && result.ok ? result.value : null;
  /**
   * `app.has_lab_permission` refuses every permission of a role that requires two-step sign-in while the
   * session is still `aal1` (35 R-086). So "Create key" would refuse with `IAM.NOT_A_MEMBER` for a genuine
   * lab engineer who simply has not stepped up — a refusal that reads as "you are not allowed" when the
   * truth is "not yet in this session". The section says which it is instead of hiding the difference.
   */
  const myRoleCode = (membersResult !== null && membersResult.ok ? membersResult.value.members : []).find((m) => m.userId === actor.userId)?.roleCode ?? null;
  const myRole = myRoleCode === null || !rolesResult.ok ? null : (rolesResult.value.roles.find((r) => r.roleCode === myRoleCode) ?? null);
  const needsStepUp = actor.aal !== 'aal2' && myRole?.requiresMfa === true;
  const when = (iso: string) => formatDate(iso, { timeZone: actor.timeZone });

  const labels: ApiKeyLabels = {
    create: t('L-17.keys.create.title'),
    name: t('L-17.keys.create.name.label'),
    nameHint: t('L-17.keys.create.name.hint'),
    scopes: t('L-17.keys.create.scopes.label'),
    scopeLabels: Object.fromEntries((data?.scopes ?? []).map((s) => [s, tDynamic(`L-17.keys.scope.${s}`, 'L-17.keys.scopes')])),
    expiry: t('L-17.keys.create.expiry.label'),
    expiryHint: t('L-17.keys.create.expiry.hint', { max: data?.maxExpiryDays ?? 0 }),
    expiryOptions: EXPIRY_DAYS.filter((d) => d <= (data?.maxExpiryDays ?? 0)).map((d) => ({ value: String(d), label: t('L-17.keys.create.expiry.days', { days: d }) })),
    ip: t('L-17.keys.create.ip.label'),
    ipHint: t('L-17.keys.create.ip.hint'),
    submit: t('L-17.keys.create.submit'),
    shownOnceTitle: t('L-17.keys.shownOnce.title'),
    shownOnce: t('L-17.keys.shownOnce'),
    value: t('L-17.keys.value.label'),
    stored: t('L-17.keys.stored.label'),
    rotate: t('L-17.keys.rotate'),
    rotatedTitle: t('L-17.keys.rotate.title'),
  };

  const expiring = (data?.keys ?? []).filter((k) => k.expiringSoon);

  return (
    <Card title={t('L-17.keys.title')} headingLevel={2}>
      <p>{t('L-17.keys.lede')}</p>

      {notice === 'key_revoked' ? <Banner tone="standing">{t('L-17.keys.notice.revoked')}</Banner> : null}
      {errorCode === null ? null : <Banner tone="restricted">{tError(errorCode)}</Banner>}
      {result !== null && !result.ok ? <Banner tone="notice">{tError(result.error.code)}</Banner> : null}

      {/* The API is v1: until the flag is on there is nothing to make a key for, and the page says so. */}
      {data !== null && !data.apiAvailable ? (
        <Banner tone="info" title={t('L-17.keys.unavailable.title')}>
          {t('L-17.keys.unavailable')}
        </Banner>
      ) : null}

      {!needsStepUp ? null : (
        <Banner tone="review" title={t('L-17.keys.stepUp.title')} action={<Link href="/auth/mfa">{t('L-21.stepUp.action')}</Link>}>
          {t('L-17.keys.stepUp')}
        </Banner>
      )}

      {expiring.length === 0 ? null : (
        <Banner tone="notice" title={t('L-17.keys.expiringSoon.title')}>
          {t('L-17.keys.expiringSoon', { count: expiring.length, days: data?.expiryNoticeDays ?? 14 })}
        </Banner>
      )}

      {data === null || data.keys.length === 0 ? (
        <EmptyState title={t('L-17.keys.empty.title')}>{t('L-17.keys.empty')}</EmptyState>
      ) : (
        <Table caption={t('L-17.keys.table')} captionHidden density="compact">
          <thead>
            <tr>
              <Th>{t('L-17.keys.name')}</Th>
              <Th>{t('L-17.keys.prefix')}</Th>
              <Th>{t('L-17.keys.scopes')}</Th>
              <Th>{t('L-17.keys.projects')}</Th>
              <Th>{t('L-17.keys.expires')}</Th>
              <Th>{t('L-17.keys.lastUsed')}</Th>
              <Th>{t('L-17.keys.status')}</Th>
              <Th>{t('L-17.keys.actions')}</Th>
            </tr>
          </thead>
          <tbody>
            {data.keys.map((key) => (
              <tr key={key.apiKeyId}>
                <Td>
                  {key.name}
                  {key.rotatedFromId === null ? null : <p>{t('L-17.keys.rotatedFrom')}</p>}
                </Td>
                <Td>
                  <code>{key.keyPrefix}</code>
                </Td>
                <Td>{key.scopes.map((s) => tDynamic(`L-17.keys.scope.${s}`, 'L-17.keys.scopes')).join('; ')}</Td>
                <Td>{key.projectScope === 'all' ? t('L-17.keys.projects.all') : t('L-17.keys.projects.selected', { count: key.projectIds.length })}</Td>
                <Td>{when(key.expiresAt)}</Td>
                <Td>
                  {key.lastUsedAt === null
                    ? t('L-17.keys.lastUsed.never')
                    : `${when(key.lastUsedAt)}${key.lastUsedIpRegion === null ? '' : ` · ${key.lastUsedIpRegion}`}`}
                </Td>
                <Td>
                  <StatusChip tone={STATE_TONE[key.state] ?? 'notice'}>{tDynamic(`L-17.keys.state.${key.state}`, 'L-17.keys.state.active')}</StatusChip>
                </Td>
                <Td>
                  {key.state !== 'active' || needsStepUp ? (
                    '—'
                  ) : (
                    <>
                      <RotateApiKey apiKeyId={key.apiKeyId} labels={labels} />
                      <form action={revokeApiKeyAction}>
                        <input type="hidden" name="apiKeyId" value={key.apiKeyId} />
                        <Button type="submit" variant="tertiary" size="sm">
                          {t('L-17.keys.revoke')}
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

      {data !== null && data.apiAvailable && !needsStepUp ? <CreateApiKey labels={labels} scopes={data.scopes} /> : null}
    </Card>
  );
}
