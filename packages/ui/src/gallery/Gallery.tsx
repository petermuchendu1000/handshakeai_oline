import type { ReactNode } from 'react';
import { Badge, StatusChip } from '../components/Badge';
import { Banner, EnvironmentBanner, type Environment } from '../components/Banner';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { EmptyState } from '../components/EmptyState';
import { ErrorState } from '../components/ErrorState';
import { Checkbox, ChoiceGroup, Field, Input, Radio, Select, Textarea } from '../components/Field';
import { Link } from '../components/Link';
import { Pagination } from '../components/Pagination';
import { Skeleton } from '../components/Skeleton';
import { Stepper } from '../components/Stepper';
import { Table, Td, Th } from '../components/Table';
import { TabNav } from '../components/TabNav';
import { Tabs } from '../components/Tabs';
import { Icon, iconNames } from '../icons/Icon';
import { Gate } from '../product/Gate';
import { LedgerFigure, LedgerFigureSkeleton } from '../product/LedgerFigure';
import { MoneyAmount } from '../product/MoneyAmount';
import { PayLineTable } from '../product/PayLine';
import { StandingBadge, type StandingStatus } from '../product/StandingBadge';
import { TermsChipRow } from '../product/TermsChipRow';
import { WorkLogMeter } from '../product/WorkLogMeter';
import { color, colorTokenNames, type ThemeName } from '../tokens/color';
import { checkContrast } from '../tokens/contrast';
import { fontSize, radius, shadow, space } from '../tokens/scales';
import { GalleryInteractive } from './GalleryInteractive';
import { SAMPLE_NOW, samplePayLines, sampleFigures, sampleSteps } from './samples';

export const gallerySections = [
  { id: 'tokens', title: 'Tokens' },
  { id: 'type', title: 'Typography' },
  { id: 'actions', title: 'Buttons and links' },
  { id: 'forms', title: 'Form fields' },
  { id: 'surfaces', title: 'Cards, badges and status' },
  { id: 'standing', title: 'Standing' },
  { id: 'navigation', title: 'Navigation' },
  { id: 'tables', title: 'Tables' },
  { id: 'feedback', title: 'Banners, dialogs and toasts' },
  { id: 'states', title: 'Loading, empty and error states' },
  { id: 'stepper', title: 'Step rail' },
  { id: 'gate', title: 'Gate' },
  { id: 'ledger', title: 'Ledger figure' },
  { id: 'money', title: 'Money and pay lines' },
  { id: 'workspace', title: 'Terms and Work log' },
  { id: 'shells', title: 'Shells' },
] as const;

export const shellNames = ['marketing', 'practitioner', 'workspace', 'lab', 'ops'] as const;
export type ShellName = (typeof shellNames)[number];

function Section({
  id,
  title,
  children,
  lede,
}: {
  id: string;
  title: string;
  children: ReactNode;
  lede?: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="g-section">
      <h2 id={`${id}-h`} className="pa-h2">
        {title}
      </h2>
      {lede ? <p className="g-lede">{lede}</p> : null}
      {children}
    </section>
  );
}

function Specimen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="g-specimen">
      <h3 className="g-specimen__title">{title}</h3>
      <div className="g-specimen__body">{children}</div>
    </div>
  );
}

function Swatches({ theme }: { theme: ThemeName }) {
  const results = checkContrast([theme]);
  const best = (name: string) => {
    const rows = results.filter((r) => r.fg === name);
    if (rows.length === 0) return null;
    const min = Math.min(...rows.map((r) => r.ratio));
    const req = Math.max(...rows.map((r) => r.min));
    return `${min.toFixed(2)}:1 min (needs ${req})`;
  };
  return (
    <ul className="g-swatches">
      {colorTokenNames.map((name) => (
        <li key={name} className="g-swatch">
          <span
            className="g-swatch__chip"
            style={{ background: `var(--pa-${name})` }}
            aria-hidden="true"
          />
          <span className="g-swatch__name pa-mono">--pa-{name}</span>
          <span className="g-swatch__hex pa-mono">{color[theme][name]}</span>
          {best(name) ? <span className="g-swatch__ratio">{best(name)}</span> : null}
        </li>
      ))}
    </ul>
  );
}

const standingStates: StandingStatus[] = ['good_standing', 'notice', 'review', 'restricted'];

export type GalleryProps = {
  theme: ThemeName;
  /** Link to this page in the other theme. */
  themeHrefs: Record<ThemeName, string>;
  /** Link to a shell preview page. */
  shellHref: (name: ShellName) => string;
  environment?: Environment;
};

/**
 * Every @pantheons/ui component on one page, in one theme. Server-rendered; only the
 * Tabs, dialog and toast demos hydrate. All values are labelled samples.
 */
export function Gallery({ theme, themeHrefs, shellHref, environment }: GalleryProps) {
  const contrast = checkContrast([theme]);
  const failures = contrast.filter((r) => !r.pass).length;
  const lowestText = Math.min(...contrast.filter((r) => r.min === 4.5).map((r) => r.ratio));
  return (
    <div className="g-page pa-root" data-theme={theme}>
      <a className="pa-skip-link" href="#main">
        Skip to content
      </a>
      {environment ? <EnvironmentBanner environment={environment} /> : null}
      <header className="g-header">
        <div>
          <p className="pa-eyebrow">Design system</p>
          <h1 className="pa-display">Pantheons UI gallery</h1>
          <p className="pa-lede">
            Every component in the {theme === 'light' ? 'light “paper”' : 'dark “lab”'} mood. All
            values on this page are labelled samples; none is a real figure, person or client.
          </p>
        </div>
        <nav aria-label="Theme" className="g-theme">
          <a
            href={themeHrefs.light}
            aria-current={theme === 'light' ? 'page' : undefined}
            className="pa-fork__seg"
          >
            Light (paper)
          </a>
          <a
            href={themeHrefs.dark}
            aria-current={theme === 'dark' ? 'page' : undefined}
            className="pa-fork__seg"
          >
            Dark (lab)
          </a>
        </nav>
      </header>
      <div className="g-layout">
        <nav aria-label="Sections" className="g-toc">
          <ul>
            {gallerySections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="pa-link pa-link--quiet">
                  {s.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <main id="main" className="g-main">
          <Section
            id="tokens"
            title="Tokens"
            lede={
              <>
                Colour tokens for this mood with the lowest contrast ratio of each against the
                backgrounds it is used on. {contrast.length - failures} of {contrast.length}{' '}
                required pairs pass WCAG 2.2 AA; the lowest text ratio is {lowestText.toFixed(2)}:1.
              </>
            }
          >
            <Swatches theme={theme} />
            <div className="g-grid g-grid--3">
              <Specimen title="Spacing (4px base)">
                <ul className="g-scale">
                  {Object.entries(space).map(([k, v]) => (
                    <li key={k}>
                      <span className="g-space" style={{ width: v }} aria-hidden="true" />
                      <span className="pa-mono">
                        space-{k} · {v}px
                      </span>
                    </li>
                  ))}
                </ul>
              </Specimen>
              <Specimen title="Radius">
                <ul className="g-scale">
                  {Object.entries(radius).map(([k, v]) => (
                    <li key={k}>
                      <span
                        className="g-radius"
                        style={{ borderRadius: v === 9999 ? 9999 : v }}
                        aria-hidden="true"
                      />
                      <span className="pa-mono">
                        {k} · {v === 9999 ? 'pill' : `${v}px`}
                      </span>
                    </li>
                  ))}
                </ul>
              </Specimen>
              <Specimen title="Elevation">
                <ul className="g-scale">
                  {Object.keys(shadow).map((k) => (
                    <li key={k}>
                      <span
                        className="g-shadow"
                        style={{ boxShadow: `var(--pa-shadow-${k})` }}
                        aria-hidden="true"
                      />
                      <span className="pa-mono">shadow-{k}</span>
                    </li>
                  ))}
                </ul>
              </Specimen>
            </div>
          </Section>

          <Section
            id="type"
            title="Typography"
            lede="Source Serif 4 for display and headings, Public Sans for UI and body, JetBrains Mono for figures and IDs."
          >
            <div className="g-stack">
              <p className="pa-eyebrow">Eyebrow in small caps</p>
              <p className="pa-display">Display heading sample</p>
              <p className="pa-h1">Page title sample (serif 30)</p>
              <p className="pa-h2">Section title sample (serif 24)</p>
              <p className="pa-lede">Lede sample, one line under the heading (18).</p>
              <p className="pa-body">
                Body sample at 16px. Practitioners, Referees and labs read the same type everywhere;
                app body is never below 16.
              </p>
              <p className="pa-reading">
                Reading sample in serif at 17/1.65 for workspace responses and legal text, held to a
                measure of about 72 characters so long passages stay comfortable.
              </p>
              <p className="pa-meta">Meta sample · 12px at weight 500 in ink-600</p>
              <p className="pa-mono">BR-SAMPLE1 · ST-SAMPLE · 0123456789</p>
              <ul className="g-scale g-scale--inline">
                {Object.keys(fontSize).map((k) => (
                  <li key={k} className="pa-mono">
                    {k}
                  </li>
                ))}
              </ul>
            </div>
          </Section>

          <Section id="actions" title="Buttons and links">
            <div className="g-row">
              <Button>Primary action</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="tertiary">Tertiary</Button>
              <Button variant="danger">Destructive</Button>
              <Button disabled>Disabled</Button>
              <Button href="#actions" iconEnd="arrow-right">
                Link as button
              </Button>
              <Button size="sm" variant="secondary" iconStart="flag">
                Small
              </Button>
            </div>
            <div className="g-row">
              <Link href="#actions">Inline link</Link>
              <Link href="#actions" arrow>
                Tertiary link with arrow
              </Link>
              <Link href="https://example.com" target="_blank">
                External link
              </Link>
              <Link href="#actions" quiet>
                Quiet link
              </Link>
            </div>
            <div className="g-row g-icons" aria-label="Icon set" role="group">
              {iconNames.map((n) => (
                <span key={n} className="g-icon" title={n}>
                  <Icon name={n} size={24} />
                  <span className="pa-meta">{n}</span>
                </span>
              ))}
            </div>
          </Section>

          <Section
            id="forms"
            title="Form fields"
            lede="Native controls with labels, hints and server-rendered errors; every form posts without JavaScript."
          >
            <form className="g-grid g-grid--2" action="#forms" method="get">
              <Field label="Full name" hint="As it appears on your sample credential." required>
                <Input name="name" autoComplete="name" />
              </Field>
              <Field
                label="Email"
                error="Enter an email address in the format name@example.com."
                required
              >
                <Input name="email" type="email" defaultValue="not-an-email" />
              </Field>
              <Field label="Field of practice" showOptional>
                <Select
                  name="field"
                  placeholder="Choose a field"
                  options={[
                    { value: 'med', label: 'Sample field A' },
                    { value: 'law', label: 'Sample field B' },
                  ]}
                />
              </Field>
              <Field
                label="Why are you querying this line?"
                hint="Sample hint for a longer answer."
              >
                <Textarea name="reason" />
              </Field>
              <ChoiceGroup legend="What is wrong? (sample)" required>
                <Radio name="what" value="time" label="Time is wrong" defaultChecked />
                <Radio name="what" value="rate" label="Rate is wrong" />
                <Radio
                  name="what"
                  value="other"
                  label="Something else"
                  hint="Sample hint under an option."
                />
              </ChoiceGroup>
              <ChoiceGroup legend="Notifications (sample)" error="Choose at least one channel.">
                <Checkbox name="n" value="email" label="Email" />
                <Checkbox name="n" value="app" label="In-app" defaultChecked />
              </ChoiceGroup>
              <div className="g-row">
                <Button type="submit">Submit example</Button>
                <Button variant="tertiary" href="#forms">
                  Cancel
                </Button>
              </div>
            </form>
          </Section>

          <Section id="surfaces" title="Cards, badges and status">
            <div className="g-grid g-grid--3">
              <Card
                eyebrow="Sample engagement"
                title="Card title"
                headingLevel={3}
                actions={
                  <Button size="sm" variant="secondary">
                    Open
                  </Button>
                }
                footer={
                  <Link href="#surfaces" arrow>
                    See details
                  </Link>
                }
              >
                <p className="pa-body">
                  Card body text. Borders by default, no shadow, 8px radius.
                </p>
              </Card>
              <Card variant="sunk" title="Sunk card" headingLevel={3}>
                <p className="pa-body">Well colour for table headers and the workspace canvas.</p>
              </Card>
              <Card title="Badges" headingLevel={3}>
                <div className="g-row">
                  <Badge>Brief</Badge>
                  <Badge>Calibration</Badge>
                  <Badge variant="outline">Optional</Badge>
                  <Badge variant="seal" icon="seal">
                    Paid qualification
                  </Badge>
                </div>
              </Card>
            </div>
            <div className="g-row">
              <StatusChip tone="standing">Paid</StatusChip>
              <StatusChip tone="notice">Pending</StatusChip>
              <StatusChip tone="review">Challenge in progress</StatusChip>
              <StatusChip tone="restricted">Payment failed</StatusChip>
              <StatusChip tone="neutral">Draft</StatusChip>
            </div>
          </Section>

          <Section
            id="standing"
            title="Standing"
            lede="The four Standing states, each with its own glyph, text and colour."
          >
            <div className="g-row">
              {standingStates.map((s) => (
                <StandingBadge key={s} status={s} />
              ))}
            </div>
            <div className="g-row">
              {standingStates.map((s) => (
                <StandingBadge key={s} status={s} variant="hero" />
              ))}
            </div>
            <div className="g-row">
              {standingStates.map((s) => (
                <span key={s} className="g-dot-demo">
                  <StandingBadge status={s} variant="dot" />{' '}
                  <span className="pa-caption">Rail dot</span>
                </span>
              ))}
            </div>
          </Section>

          <Section id="navigation" title="Navigation">
            <Breadcrumbs
              items={[
                { label: 'Pay', href: '#navigation' },
                { label: 'Statements', href: '#navigation' },
                { label: 'Sample statement' },
              ]}
            />
            <TabNav
              label="Sample project sections"
              items={[
                { href: '#navigation', label: 'Overview', current: true },
                { href: '#navigation', label: 'Set up' },
                { href: '#navigation', label: 'Measure', count: 3 },
                { href: '#navigation', label: 'Receive' },
              ]}
            />
            <Tabs
              label="Sample in-page tabs"
              items={[
                {
                  id: 'standard',
                  label: 'Standard',
                  content: (
                    <p className="pa-body">
                      Sample Standard panel. Without JavaScript every panel is shown.
                    </p>
                  ),
                },
                {
                  id: 'examples',
                  label: 'Examples',
                  content: <p className="pa-body">Sample examples panel.</p>,
                },
                {
                  id: 'notes',
                  label: 'Notes',
                  content: <p className="pa-body">Sample notes panel.</p>,
                },
              ]}
            />
            <Pagination page={4} pageCount={12} hrefTemplate="#navigation-page-{page}" />
          </Section>

          <Section id="tables" title="Tables">
            <Table caption="Sample table with numeric columns">
              <thead>
                <tr>
                  <Th>Item</Th>
                  <Th>Status</Th>
                  <Th numeric>Hours</Th>
                  <Th numeric>Amount</Th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <Td>Sample row one</Td>
                  <Td>
                    <StatusChip tone="standing">Paid</StatusChip>
                  </Td>
                  <Td numeric>1.5</Td>
                  <Td numeric>
                    <MoneyAmount amountMinor="9000" currency="GBP" />
                  </Td>
                </tr>
                <tr>
                  <Td>Sample row two</Td>
                  <Td>
                    <StatusChip tone="notice">Pending</StatusChip>
                  </Td>
                  <Td numeric>0.75</Td>
                  <Td numeric>
                    <MoneyAmount amountMinor="4500" currency="GBP" />
                  </Td>
                </tr>
              </tbody>
            </Table>
            <Table caption="Sample compact table (ops density)" density="compact">
              <thead>
                <tr>
                  <Th>Case</Th>
                  <Th>Owner</Th>
                  <Th numeric>Business days left</Th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <Td className="pa-mono">CASE-SAMPLE-1</Td>
                  <Td>Sample reviewer</Td>
                  <Td numeric>6</Td>
                </tr>
                <tr>
                  <Td className="pa-mono">CASE-SAMPLE-2</Td>
                  <Td>Sample reviewer</Td>
                  <Td numeric>1</Td>
                </tr>
              </tbody>
            </Table>
          </Section>

          <Section id="feedback" title="Banners, dialogs and toasts">
            <div className="g-stack">
              <Banner
                title="Sample information banner"
                action={<Link href="#feedback">Read more</Link>}
              >
                <p>Sample body text with one action.</p>
              </Banner>
              <Banner tone="standing" title="Sample: paid in full">
                <p>Standing tone carries safe, paid and verified states.</p>
              </Banner>
              <Banner tone="notice" title="Sample: these figures may be behind">
                <p>Notice tone carries pending and attention states.</p>
              </Banner>
              <Banner tone="review" title="Sample: an account review is open">
                <p>Review tone carries open reviews and challenges.</p>
              </Banner>
              <Banner
                tone="restricted"
                title="Sample: some access is restricted while a review is open"
              >
                <p>Restricted tone carries restrictions, errors and destructive actions.</p>
              </Banner>
              <div className="g-env">
                <EnvironmentBanner environment="local" />
                <EnvironmentBanner environment="preview" prNumber={1} />
                <EnvironmentBanner environment="staging" />
              </div>
              <GalleryInteractive />
            </div>
          </Section>

          <Section id="states" title="Loading, empty and error states">
            <div className="g-grid g-grid--2">
              <Specimen title="Skeleton (user-specific data only)">
                <div className="g-stack">
                  <Skeleton width="60%" label="Loading sample data" />
                  <Skeleton width="90%" />
                  <Skeleton width="40%" />
                </div>
              </Specimen>
              <EmptyState
                title="No briefs in Sample field this week"
                next="Sample: expected next, week of 19 Oct."
                action={<Button variant="secondary">Get notified</Button>}
                headingLevel={3}
              />
            </div>
            <Card padding="lg">
              <ErrorState
                headingLevel={3}
                title="We couldn’t load this sample statement"
                safety="Your pay is not affected. Sample: your answers up to step 3 are saved."
                nextSteps="Try again, or download the statement PDF, which is generated separately."
                contact={
                  <>
                    Still stuck? <Link href="#states">Contact a person</Link>.
                  </>
                }
                reference="ERR-SAMPLE"
                primaryAction={<Button>Try again</Button>}
                secondaryAction={<Link href="#states">Back to Pay</Link>}
              />
            </Card>
          </Section>

          <Section
            id="stepper"
            title="Step rail"
            lede="Every row shows its status in words, Required or Optional, effort and paid or unpaid (C1)."
          >
            <div className="g-narrow">
              <Stepper
                title="Sample application"
                summary="1 of 5 steps · about 30 min left (sample)"
                steps={sampleSteps}
              />
            </div>
          </Section>

          <Section
            id="gate"
            title="Gate"
            lede="Commitment copy renders its pre-live variant unless the Commitment Register says claimed. Only one variant reaches the HTML."
          >
            <div className="g-grid g-grid--2">
              <Specimen title="Pre-live (default, fails closed)">
                <p className="pa-body">
                  <Gate
                    commitment="C4"
                    annotate
                    live="Example live variant: a person who was not involved decides your review within the published time."
                    prelive="Example pre-live variant: we are building the review process and will publish its timings before it goes live."
                  />
                </p>
              </Specimen>
              <Specimen title="Live (claimed)">
                <p className="pa-body">
                  <Gate
                    commitment="C4"
                    variant="live"
                    claimability="claimed"
                    annotate
                    live="Example live variant: a person who was not involved decides your review within the published time."
                    prelive="Example pre-live variant: we are building the review process and will publish its timings before it goes live."
                  />
                </p>
              </Specimen>
            </div>
          </Section>

          <Section
            id="ledger"
            title="Ledger figure"
            lede="Value, unit, label, definition, as-of date, n and a method link, in every state. Values are samples."
          >
            <div className="g-grid g-grid--3">
              <LedgerFigure
                figure={sampleFigures.count!}
                size="display"
                unit="sample units"
                tag="Sample"
                now={SAMPLE_NOW}
              />
              <LedgerFigure figure={sampleFigures.money!} tag="Sample" now={SAMPLE_NOW} />
              <LedgerFigure
                figure={sampleFigures.ratio!}
                tag="Sample"
                now={SAMPLE_NOW}
                inspectHref="#ledger"
              />
              <LedgerFigure figure={sampleFigures.coefficient!} tag="Sample" now={SAMPLE_NOW} />
              <LedgerFigure figure={sampleFigures.preLive!} tag="Sample" now={SAMPLE_NOW} />
              <LedgerFigure figure={sampleFigures.suppressed!} tag="Sample" now={SAMPLE_NOW} />
              <LedgerFigure figure={sampleFigures.stale!} tag="Sample" now={SAMPLE_NOW} />
              <LedgerFigure figure={sampleFigures.restated!} tag="Sample" now={SAMPLE_NOW} />
              <LedgerFigure figure={sampleFigures.notApplicable!} tag="Sample" now={SAMPLE_NOW} />
              <LedgerFigure figure={sampleFigures.unavailable!} tag="Sample" now={SAMPLE_NOW} />
              <LedgerFigureSkeleton label="Sample figure while loading" />
            </div>
            <p className="pa-body">
              Inline use:{' '}
              <LedgerFigure
                figure={sampleFigures.ratio!}
                size="inline"
                label="sample rate"
                now={SAMPLE_NOW}
              />
            </p>
          </Section>

          <Section
            id="money"
            title="Money and pay lines"
            lede="Integer minor units, formatted with each currency's own digits, tabular numerals."
          >
            <div className="g-row">
              <MoneyAmount amountMinor="123456" currency="GBP" />
              <MoneyAmount amountMinor="6000" currency="GBP" per="hour" />
              <MoneyAmount amountMinor="1400" currency="USD" per="brief" />
              <MoneyAmount amountMinor="1234" currency="JPY" />
              <MoneyAmount amountMinor="123456789012345678901" currency="EUR" />
            </div>
            <PayLineTable
              caption="Sample engagement · statement lines"
              lines={samplePayLines}
              subtotal={{ label: 'Sample subtotal', amountMinor: '19200', currency: 'GBP' }}
            />
          </Section>

          <Section id="workspace" title="Terms and Work log">
            <TermsChipRow
              terms={[
                {
                  id: 'notice',
                  label: 'Notice: sample days',
                  definition: 'Sample definition of the notice term.',
                  href: '#workspace',
                },
                {
                  id: 'rate',
                  label: 'Rate Lock',
                  definition: 'Sample definition of Rate Lock.',
                  href: '#workspace',
                },
                {
                  id: 'qual',
                  label: 'Paid qualification',
                  definition: 'Sample definition of a paid qualification.',
                },
                {
                  id: 'log',
                  label: 'Work log: output only',
                  definition: 'Sample definition of the Work log policy.',
                },
                {
                  id: 'short',
                  label: 'Notice: shorter than standard (sample)',
                  tone: 'notice',
                  definition: 'Sample: weaker terms are shown, never hidden.',
                },
              ]}
            />
            <div className="g-stack">
              <WorkLogMeter
                elapsedSeconds={14 * 60}
                estimate={{ minSeconds: 12 * 60, maxSeconds: 18 * 60 }}
                policyHref="#workspace"
              />
              <WorkLogMeter
                elapsedSeconds={24 * 60}
                estimate={{ minSeconds: 12 * 60, maxSeconds: 18 * 60 }}
              />
              <WorkLogMeter
                elapsedSeconds={9 * 60}
                estimate={{ minSeconds: 12 * 60, maxSeconds: 18 * 60 }}
                paused
              />
            </div>
          </Section>

          <Section
            id="shells"
            title="Shells"
            lede="One layout per surface. Each opens as its own page so its landmarks and mobile chrome render as they will in the app."
          >
            <ul className="g-shells">
              {shellNames.map((n) => (
                <li key={n}>
                  <Link href={shellHref(n)} arrow>
                    {n === 'lab'
                      ? 'Lab portal'
                      : n === 'ops'
                        ? 'Ops console'
                        : `${n[0]!.toUpperCase()}${n.slice(1)}`}{' '}
                    shell
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
        </main>
      </div>
    </div>
  );
}
