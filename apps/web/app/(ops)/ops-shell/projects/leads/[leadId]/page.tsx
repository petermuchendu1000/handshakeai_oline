import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Button, Card, Field, PageHeader, Select, formatDate } from '@pantheons/ui';
import { GetLead } from '@pantheons/contracts/labs';
import { requireActor } from '@/server/actor';
import { runQuery } from '@/server/composition';
import { getServerEnv } from '@/server/env';
import { OpsSurfaceShell } from '@/shells/surface-shells';
import { disqualifyLeadAction, qualifyLeadAction, recordLeadContactAction } from '../../../../../(labs)/labs-shell/_labs/actions';
import { t, tDynamic } from '../../../../../(labs)/labs-shell/_labs/messages';
import { MetaList, Outcome, Status, Unavailable, type Search } from '../../../../../(labs)/labs-shell/_labs/parts';

/**
 * A-06 (Leads) Lead, `/projects/leads/:leadId` (13 §4.1). What the lead form captured, the reply clock, and the
 * three decisions a delivery lead can record. Converting a lead to a tenant is a separate step with its own
 * two-person checks and is not offered here.
 */
export const pageId = 'A-06';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: t('A-06.lead.title') };

const DISQUALIFY_REASONS = ['practitioner_misrouted', 'not_a_fit', 'no_response', 'spam'] as const;
const CHANNELS = ['email', 'call', 'meeting', 'other'] as const;

export default async function Page({ params, searchParams }: { params: Promise<{ leadId: string }>; searchParams: Promise<Search> }) {
  const { leadId } = await params;
  const sp = await searchParams;
  const path = `/projects/leads/${leadId}`;
  const { actor, view } = await requireActor(path);
  if (view.aal !== 'aal2') redirect(`/auth/mfa${view.mfaEnrolled ? '' : '/setup'}?next=${encodeURIComponent(path)}`);

  const result = await runQuery(GetLead, actor, { leadId });
  const title = t('A-06.lead.title');

  if (!result.ok) {
    return (
      <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/projects">
        <PageHeader title={title} />
        <Unavailable
          title={t('A-06.lead.unavailable')}
          primary={<Button href="/projects?view=leads">{t('A-06.header.title')}</Button>}
          secondary={<Link href="/projects">{t('A-06.views.live')}</Link>}
        />
      </OpsSurfaceShell>
    );
  }

  const lead = result.value;
  const open = lead.status === 'new' || lead.status === 'contacted' || lead.status === 'qualified';

  return (
    <OpsSurfaceShell environment={getServerEnv().ENVIRONMENT} currentHref="/projects">
      <PageHeader
        title={lead.organisationName}
        eyebrow={lead.ref}
        lede={t('A-06.lead.deck', { date: formatDate(lead.submittedAt) })}
        breadcrumbs={[{ label: t('A-06.header.title'), href: '/projects?view=leads' }, { label: lead.ref }]}
      />
      <Outcome sp={sp} />

      <Card title={t('A-06.lead.whatTheyAsked')} headingLevel={2}>
        <MetaList
          label={t('A-06.lead.whatTheyAsked')}
          rows={[
            [t('A-06.leads.status'), <Status key="s" value={lead.status} />],
            [t('A-06.leads.type'), tDynamic(`component.orgType.${lead.organisationType}`, 'component.orgType.other')],
            [t('A-06.leads.needs'), lead.needs.map((n) => tDynamic(`component.leadNeed.${n}`, 'component.leadNeed.other')).join(', ')],
            [t('A-06.lead.timeline'), lead.timeline ? tDynamic(`component.leadTimeline.${lead.timeline}`, 'component.leadTimeline.other') : null],
            [t('A-06.lead.security'), lead.securityNeed ? tDynamic(`component.leadSecurity.${lead.securityNeed}`, 'component.leadSecurity.other') : null],
            [t('A-06.lead.contact'), `${lead.fullName}${lead.roleTitle ? ` · ${lead.roleTitle}` : ''}`],
            [t('A-06.lead.email'), lead.workEmail],
            [t('A-06.lead.booking'), lead.bookingRef],
            [t('A-06.lead.notes'), lead.notes],
            [t('A-06.lead.disqualified'), lead.disqualifiedReason ? tDynamic(`component.disqualify.${lead.disqualifiedReason}`, 'component.disqualify.other') : null],
          ]}
        />
      </Card>

      {open ? (
        <Card title={t('A-06.lead.decisions')} headingLevel={2}>
          <form action={recordLeadContactAction} className="pa-labs-form">
            <input type="hidden" name="leadId" value={leadId} />
            <Field label={t('A-06.lead.channel')} required>
              <Select
                name="channel"
                required
                placeholder={t('component.choose')}
                options={CHANNELS.map((c) => ({ value: c, label: tDynamic(`component.channel.${c}`, 'component.channel.other') }))}
              />
            </Field>
            <Button type="submit" variant="secondary">
              {t('A-06.lead.recordContact')}
            </Button>
          </form>

          <form action={qualifyLeadAction} className="pa-labs-form">
            <input type="hidden" name="leadId" value={leadId} />
            <Button type="submit" variant="primary">
              {t('A-06.lead.qualify')}
            </Button>
          </form>

          <form action={disqualifyLeadAction} className="pa-labs-form">
            <input type="hidden" name="leadId" value={leadId} />
            <Field label={t('A-06.lead.disqualifyReason')} required>
              <Select
                name="reason"
                required
                placeholder={t('component.choose')}
                options={DISQUALIFY_REASONS.map((r) => ({ value: r, label: tDynamic(`component.disqualify.${r}`, 'component.disqualify.other') }))}
              />
            </Field>
            <Button type="submit" variant="tertiary">
              {t('A-06.lead.disqualify')}
            </Button>
          </form>
        </Card>
      ) : (
        <Card title={t('A-06.lead.decisions')} headingLevel={2}>
          <p className="pa-labs-meta">{t('A-06.lead.closed')}</p>
          {lead.convertedLabOrgId ? <p className="pa-labs-meta">{t('A-06.lead.converted')}</p> : null}
        </Card>
      )}
    </OpsSurfaceShell>
  );
}
