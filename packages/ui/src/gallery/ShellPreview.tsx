import { Badge, StatusChip } from '../components/Badge';
import { Banner, EnvironmentBanner, type Environment } from '../components/Banner';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { EmptyState } from '../components/EmptyState';
import { Input } from '../components/Field';
import { Link } from '../components/Link';
import { Stepper } from '../components/Stepper';
import { Table, Td, Th } from '../components/Table';
import { Gate } from '../product/Gate';
import { LedgerFigure } from '../product/LedgerFigure';
import { MoneyAmount } from '../product/MoneyAmount';
import { StandingBadge } from '../product/StandingBadge';
import { TermsChipRow } from '../product/TermsChipRow';
import { WorkLogMeter } from '../product/WorkLogMeter';
import {
  LabShell,
  MarketingFooter,
  MarketingShell,
  OpsShell,
  PageHeader,
  PractitionerShell,
  WorkspaceShell,
} from '../shells/Shells';
import type { ThemeName } from '../tokens/color';
import type { ShellName } from './Gallery';
import { SAMPLE_NOW, sampleFigures, sampleSteps } from './samples';

/** One shell rendered as a full page with sample content (gallery and screenshots). */
export function ShellPreview({
  name,
  theme,
  galleryHref,
  environment,
}: {
  name: ShellName;
  theme?: ThemeName;
  galleryHref: string;
  environment?: Environment;
}) {
  const banner = environment ? <EnvironmentBanner environment={environment} /> : null;
  const back = (
    <div>
      <Button href={galleryHref} variant="tertiary" iconStart="arrow-left">
        Back to the gallery
      </Button>
    </div>
  );
  switch (name) {
    case 'marketing':
      return (
        <MarketingShell
          {...(theme ? { theme } : {})}
          banner={banner}
          audience="practitioners"
          audienceHrefs={{ practitioners: '#practitioners', labs: '#labs' }}
          nav={[
            { href: '#briefs', label: 'Open briefs' },
            { href: '#how', label: 'How it works' },
            { href: '#standing', label: 'Good Standing' },
            { href: '#pay', label: 'Pay' },
            { href: '#ledger', label: 'Ledger' },
            { href: '#help', label: 'Help' },
          ]}
          cta={{ href: '#join', label: 'Join a panel' }}
          signIn={{ href: '#signin', label: 'Sign in' }}
          footer={
            <MarketingFooter
              ledgerStrip={
                <div className="g-grid g-grid--3">
                  <LedgerFigure figure={sampleFigures.preLive!} tag="Sample" now={SAMPLE_NOW} />
                  <LedgerFigure figure={sampleFigures.count!} tag="Sample" now={SAMPLE_NOW} />
                  <LedgerFigure figure={sampleFigures.suppressed!} tag="Sample" now={SAMPLE_NOW} />
                </div>
              }
              columns={[
                {
                  title: 'Practitioners',
                  links: [
                    { href: '#b', label: 'Open briefs' },
                    { href: '#h', label: 'How it works' },
                    { href: '#g', label: 'Good Standing' },
                  ],
                },
                {
                  title: 'AI labs',
                  links: [
                    { href: '#s', label: 'Services' },
                    { href: '#t', label: 'Trust centre' },
                    { href: '#sc', label: 'Scope a project' },
                  ],
                },
                {
                  title: 'The Ledger',
                  links: [
                    { href: '#l', label: 'Latest report' },
                    { href: '#d', label: 'Metric definitions' },
                  ],
                },
                {
                  title: 'Company',
                  links: [
                    { href: '#a', label: 'About and independence' },
                    { href: '#st', label: 'Status' },
                    { href: '#lg', label: 'Legal hub' },
                  ],
                },
              ]}
              legal={[
                { href: '#terms', label: 'Terms' },
                { href: '#privacy', label: 'Privacy' },
                { href: '#cookies', label: 'Cookies' },
                { href: '#a11y', label: 'Accessibility' },
              ]}
              entityLine="Sample entity line (registered company name goes here)"
            />
          }
        >
          <div className="g-stack">
            <p className="pa-eyebrow">Sample marketing page</p>
            <h1 className="pa-display">Sample headline in the serif display face</h1>
            <p className="pa-lede">
              Sample lede. The header keeps one solid action per audience and the footer carries the
              Ledger strip.
            </p>
            <TermsChipRow
              terms={[
                { id: 'n', label: 'Notice: sample days' },
                { id: 'r', label: 'Rate Lock' },
                { id: 'q', label: 'Paid qualification' },
              ]}
            />
            <div className="g-row">
              <Button href="#join">Join a panel</Button>
              <Link href="#how" arrow>
                How it works
              </Link>
            </div>
            {back}
          </div>
        </MarketingShell>
      );
    case 'practitioner':
      return (
        <PractitionerShell
          {...(theme ? { theme } : {})}
          banner={banner}
          mobileTitle="Home"
          standing="good_standing"
          nav={[
            { href: '#home', label: 'Home', icon: 'home', current: true },
            { href: '#briefs', label: 'Briefs', icon: 'brief' },
            { href: '#engagements', label: 'Engagements', icon: 'engagement' },
            { href: '#pay', label: 'Pay', icon: 'pay' },
            { href: '#record', label: 'Record', icon: 'record' },
            { href: '#standing', label: 'Standing', icon: 'standing', standing: 'good_standing' },
          ]}
          railFooter={[
            { href: '#help', label: 'Help', icon: 'help' },
            { href: '#notifications', label: 'Alerts', icon: 'bell' },
            { href: '#account', label: 'Account', icon: 'user' },
          ]}
          mobileTabs={[
            { href: '#home', label: 'Home', icon: 'home', current: true },
            { href: '#briefs', label: 'Briefs', icon: 'brief' },
            { href: '#pay', label: 'Pay', icon: 'pay' },
            { href: '#record', label: 'Record', icon: 'record' },
            { href: '#standing', label: 'Standing', icon: 'standing', standing: 'good_standing' },
          ]}
        >
          <PageHeader
            title="Sample home"
            lede="Sample one-line deck under the page title."
            breadcrumbs={[{ label: 'Home' }]}
            action={<Button href="#briefs">See open briefs</Button>}
          />
          <div className="g-grid g-grid--2">
            <Card title="Standing" headingLevel={2} eyebrow="Sample">
              <StandingBadge status="good_standing" />
              <p className="pa-body">
                <Gate
                  commitment="C4"
                  live="Example live sentence."
                  prelive="Example pre-live sentence: this promise is not live yet."
                />
              </p>
            </Card>
            <Card title="Pay" headingLevel={2} eyebrow="Sample">
              <p className="pa-body">
                Scheduled: <MoneyAmount amountMinor="12345" currency="GBP" />
              </p>
              <StatusChip tone="notice">Pending</StatusChip>
            </Card>
          </div>
          <EmptyState
            title="No briefs in Sample field this week"
            next="Sample: expected next, week of 19 Oct."
            action={<Button variant="secondary">Get notified</Button>}
          />
          {back}
        </PractitionerShell>
      );
    case 'workspace':
      return (
        <WorkspaceShell
          {...(theme ? { theme } : {})}
          banner={banner}
          back={{ href: galleryHref, label: 'Back to the engagement' }}
          title="Sample engagement"
          briefRef="BR-SAMPLE1"
          chips={
            <>
              <Badge>Pairwise preference</Badge>
              <Badge variant="outline">Standard v1.0 (sample)</Badge>
            </>
          }
          workLog={
            <WorkLogMeter
              elapsedSeconds={14 * 60}
              estimate={{ minSeconds: 12 * 60, maxSeconds: 18 * 60 }}
            />
          }
          autosave="Saved · 14:02 (sample)"
          actions={
            <>
              <Button variant="tertiary" size="sm" iconStart="flag">
                Report a problem
              </Button>
              <Button variant="secondary" size="sm">
                Skip brief
              </Button>
              <Button size="sm">Submit</Button>
            </>
          }
          verdictRail={
            <ol className="g-questions">
              <li aria-current="step">1. Which response is better? (sample)</li>
              <li>2. Why? (sample)</li>
              <li>3. Confidence (sample)</li>
            </ol>
          }
          standards={
            <div className="g-stack">
              <h2 className="pa-h4">Standard v1.0 (sample)</h2>
              <Input aria-label="Search the Standard" placeholder="Search (press /)" />
              <p className="pa-body">
                Sample clause 1.1. A real Standard renders inline, with clause IDs and a diff marker
                for anything in its grace period.
              </p>
            </div>
          }
        >
          <div className="g-stack">
            <Card title="Prompt (sample)" headingLevel={2}>
              <p className="pa-reading">
                Sample prompt text set in the serif reading face at 17/1.65.
              </p>
            </Card>
            <div className="g-grid g-grid--2">
              <Card title="Response A of 2" headingLevel={2}>
                <p className="pa-reading">Sample response A.</p>
              </Card>
              <Card title="Response B of 2" headingLevel={2}>
                <p className="pa-reading">Sample response B.</p>
              </Card>
            </div>
          </div>
        </WorkspaceShell>
      );
    case 'lab':
      return (
        <LabShell
          {...(theme ? { theme } : {})}
          banner={banner}
          org={<span className="pa-wordmark">Sample lab</span>}
          nav={[
            {
              items: [
                { href: '#home', label: 'Home', icon: 'home' },
                { href: '#projects', label: 'Projects', icon: 'folder', current: true },
              ],
            },
            {
              label: 'Trust',
              items: [
                { href: '#security', label: 'Security', icon: 'lock' },
                { href: '#audit', label: 'Audit log', icon: 'clock' },
              ],
            },
            {
              items: [
                { href: '#billing', label: 'Billing', icon: 'pay' },
                { href: '#support', label: 'Support', icon: 'help' },
              ],
            },
          ]}
          breadcrumbs={[
            { label: 'Sample lab', href: '#org' },
            { label: 'Sample project', href: '#project' },
            { label: 'Quality' },
          ]}
          headerActions={
            <Button size="sm" variant="secondary">
              Export CSV
            </Button>
          }
          footerLine="Sample footer line: independence and tenant segregation statements render here once their commitments are live."
        >
          <PageHeader
            title="Sample quality page"
            lede="Figures carry definitions, n and as-of dates."
          />
          <div className="g-grid g-grid--3">
            <LedgerFigure
              figure={sampleFigures.coefficient!}
              tag="Sample"
              now={SAMPLE_NOW}
              inspectHref="#samples"
            />
            <LedgerFigure figure={sampleFigures.ratio!} tag="Sample" now={SAMPLE_NOW} />
            <LedgerFigure figure={sampleFigures.suppressed!} tag="Sample" now={SAMPLE_NOW} />
          </div>
          {back}
        </LabShell>
      );
    case 'ops':
      return (
        <OpsShell
          {...(theme ? { theme } : {})}
          banner={banner}
          environment="staging"
          roleChip="Acting as: Sample reviewer · Sample field"
          search={<Input aria-label="Search" placeholder="Search by ID, pseudonym or case" />}
          nav={[
            {
              label: 'Queues',
              items: [
                { href: '#queues', label: 'Overview', icon: 'inbox', count: 12, current: true },
              ],
            },
            {
              label: 'Vetting',
              items: [
                { href: '#apps', label: 'Applications', icon: 'user', count: 7, breaches: 1 },
              ],
            },
            { label: 'Pay', items: [{ href: '#runs', label: 'Pay runs', icon: 'pay', count: 2 }] },
            {
              label: 'Appeals',
              items: [{ href: '#appeals', label: 'Reviews', icon: 'standing', count: 3 }],
            },
          ]}
        >
          <PageHeader title="Sample queue" lede="Compact density by default." />
          <Banner tone="notice" title="Sample: two-person approval needed">
            <p>Sample banner in the ops console.</p>
          </Banner>
          <Table caption="Sample queue" density="compact">
            <thead>
              <tr>
                <Th>Case</Th>
                <Th>Subject</Th>
                <Th>SLA</Th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <Td className="pa-mono">CASE-SAMPLE-1</Td>
                <Td className="pa-mono">P-SAMPLE</Td>
                <Td>
                  <StatusChip tone="standing">On track (sample)</StatusChip>
                </Td>
              </tr>
              <tr>
                <Td className="pa-mono">CASE-SAMPLE-2</Td>
                <Td className="pa-mono">P-SAMPLE</Td>
                <Td>
                  <StatusChip tone="notice">Due soon (sample)</StatusChip>
                </Td>
              </tr>
            </tbody>
          </Table>
          <div className="g-narrow">
            <Stepper summary="Sample wizard in a narrow column" steps={sampleSteps.slice(0, 3)} />
          </div>
          {back}
        </OpsShell>
      );
  }
}
