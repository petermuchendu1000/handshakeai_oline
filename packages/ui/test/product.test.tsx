import { render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  Gate,
  LedgerFigure,
  LedgerFigureSkeleton,
  MoneyAmount,
  PayLineTable,
  StandingBadge,
  TermsChipRow,
  WorkLogMeter,
  formatLedgerValue,
  gateVariantsIndistinct,
  isStale,
  isSuppressed,
  mostSevereStanding,
  resolveGateVariant,
  type LedgerFigureData,
  type StandingStatus,
} from '../src';
import { SAMPLE_NOW, samplePayLines, sampleFigures } from '../src/gallery/samples';
import { expectNoAxeViolations } from './axe';

const fig = (k: string): LedgerFigureData => sampleFigures[k]!;

describe('Gate', () => {
  const props = { commitment: 'C4' as const, live: 'LIVE TEXT', prelive: 'PRELIVE TEXT' };

  it('fails closed: only `claimed` (or variant live) renders the live variant', () => {
    expect(resolveGateVariant({})).toBe('prelive');
    expect(resolveGateVariant({ claimability: 'claimable' })).toBe('prelive');
    expect(resolveGateVariant({ claimability: 'unknown' })).toBe('prelive');
    expect(resolveGateVariant({ claimability: 'revoked' })).toBe('prelive');
    expect(resolveGateVariant({ claimability: 'not_claimable' })).toBe('prelive');
    expect(resolveGateVariant({ claimability: 'claimed' })).toBe('live');
    expect(resolveGateVariant({ variant: 'live' })).toBe('live');
    expect(resolveGateVariant({ variant: 'prelive', claimability: 'claimed' })).toBe('prelive');
    expect(resolveGateVariant({ variant: 'live', claimability: 'claimable' })).toBe('prelive');
  });

  it('ships only the chosen variant in the server HTML', () => {
    const pre = renderToStaticMarkup(<Gate {...props} />);
    expect(pre).toContain('PRELIVE TEXT');
    expect(pre).not.toContain('LIVE TEXT"');
    expect(pre).not.toMatch(/>LIVE TEXT</);
    expect(pre).toContain('data-gate-variant="prelive"');
    const live = renderToStaticMarkup(
      <Gate {...props} variant="live" claimability="claimed" gateKey="k.c4" />,
    );
    expect(live).toContain('LIVE TEXT');
    expect(live).not.toContain('PRELIVE TEXT');
    expect(live).toContain('data-gate-commitment="C4"');
    expect(live).toContain('data-gate-key="k.c4"');
  });

  /**
   * The four gates on the practitioner Standing centre (E-39) that passed one catalogue entry to
   * both props on 10 October 2026, so all four Good Standing promises rendered their live wording
   * whether or not A-27 had claimed the commitment (ADR-0032). The copy has its own pre-live
   * variants now; these assert that the component can no longer be used that way at all.
   */
  const SHIPPED_LIVE_UNCLAIMED = [
    ['C2', 'component.standing.rights.notice'],
    ['C4', 'component.standing.rights.reasons'],
    ['C4', 'component.standing.rights.review'],
    ['C5', 'component.standing.rights.paid'],
  ] as const;

  it.each(SHIPPED_LIVE_UNCLAIMED)('refuses one entry in both variants (%s, %s)', (commitment, key) => {
    const entry = `A Good Standing promise, from ${key}.`;
    // Refused on the call site alone: not conditional on the claim state, because waiting for
    // `claimed` would surface the defect only once the promise had already shipped.
    expect(() =>
      renderToStaticMarkup(<Gate commitment={commitment} live={entry} prelive={entry} />),
    ).toThrow(/ADR-0032/);
    expect(() =>
      renderToStaticMarkup(
        <Gate commitment={commitment} live={entry} prelive={entry} variant="live" claimability="claimed" />,
      ),
    ).toThrow(/say the same thing/);
  });

  it('falls to the pre-live branch rather than throwing in front of a visitor (production)', () => {
    vi.stubEnv('NODE_ENV', 'production');
    try {
      const html = renderToStaticMarkup(
        <Gate commitment="C5" live="SAME" prelive="SAME" variant="live" claimability="claimed" />,
      );
      expect(html).toContain('data-gate-variant="prelive"');
      expect(html).toContain('data-gate-refused="indistinct-variants"');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('compares what a variant says, not how it is wrapped', () => {
    expect(() =>
      renderToStaticMarkup(
        <Gate commitment="C4" as="div" live={<p>One sentence.</p>} prelive={<p> one   SENTENCE. </p>} />,
      ),
    ).toThrow(/ADR-0032/);
    expect(gateVariantsIndistinct('one', 'another')).toBe(false);
    // Unreadable words are "cannot tell", never "the same", so a figure or icon in both
    // variants is not refused.
    expect(gateVariantsIndistinct(null, null)).toBe(false);
    expect(gateVariantsIndistinct(<hr />, <hr />)).toBe(false);
    // The Standing-centre pair as it ships now: a pre-live variant of its own.
    expect(
      gateVariantsIndistinct(
        'Notice before an engagement ends, or pay for the notice period in its place.',
        'Planned: notice before an engagement ends, or pay for the notice period in its place.',
      ),
    ).toBe(false);
  });

  it('annotates for design review and passes axe', async () => {
    const { container } = render(
      <p>
        <Gate {...props} annotate />
      </p>,
    );
    expect(screen.getByText(/Pre-live · C4/)).toBeTruthy();
    await expectNoAxeViolations(container);
  });
});

describe('LedgerFigure', () => {
  it('renders value, unit, as-of, n, definition and method link (live)', async () => {
    const { container } = render(<LedgerFigure figure={fig('money')} now={SAMPLE_NOW} />);
    const root = container.firstElementChild!;
    expect(root.getAttribute('data-definition-ref')).toBe('mdv_sample_pay_v1');
    expect(root.textContent).toContain('£12.34');
    expect(root.textContent).toContain('per hour');
    expect(root.textContent).toContain('as of 1 Oct 2026');
    expect(root.textContent).toContain('n = 50');
    expect(container.querySelector('details.pa-lf__definition > summary')!.textContent).toContain(
      'Definition',
    );
    expect(screen.getByRole('link', { name: 'How this is measured' }).getAttribute('href')).toBe(
      '/ledger/sample-figure',
    );
    await expectNoAxeViolations(container);
  });

  it('never renders a value when suppressed, even if one is passed', () => {
    const leaky: LedgerFigureData = {
      ...fig('suppressed'),
      value: { kind: 'count', int: '987654' },
      n: 3,
    };
    const html = renderToStaticMarkup(<LedgerFigure figure={leaky} now={SAMPLE_NOW} />);
    expect(html).not.toContain('987');
    expect(html).not.toContain('n = 3');
    expect(html).toContain('Fewer than 30 cases');
  });

  it('suppresses defensively below the minimum cell size', () => {
    const small: LedgerFigureData = {
      ...fig('count'),
      n: 4,
      kThreshold: 5,
      value: { kind: 'count', int: '4' },
    };
    expect(isSuppressed(small)).toBe(true);
    const html = renderToStaticMarkup(<LedgerFigure figure={small} now={SAMPLE_NOW} />);
    expect(html).toContain('data-state="suppressed"');
    expect(html).not.toMatch(/pa-lf__number/);
    expect(isSuppressed({ state: 'live', n: 5, kThreshold: 5 })).toBe(false);
  });

  it('marks figures older than one quarter as stale', () => {
    expect(isStale(fig('stale'), SAMPLE_NOW)).toBe(true);
    expect(isStale(fig('count'), SAMPLE_NOW)).toBe(false);
    render(<LedgerFigure figure={fig('stale')} now={SAMPLE_NOW} />);
    expect(screen.getByText('Older than one quarter')).toBeTruthy();
  });

  it('pre-live shows the first publication quarter and the definition, no value', () => {
    const { container } = render(<LedgerFigure figure={fig('preLive')} now={SAMPLE_NOW} />);
    expect(container.textContent).toContain('Publishing 2027-Q1');
    expect(container.textContent).toContain('Sample definition shown before the first publication');
    expect(container.querySelector('.pa-lf__number')).toBeNull();
  });

  it('renders restated, not applicable, unavailable and loading states', async () => {
    const { container } = render(
      <div>
        <LedgerFigure figure={fig('restated')} now={SAMPLE_NOW} />
        <LedgerFigure figure={fig('notApplicable')} now={SAMPLE_NOW} />
        <LedgerFigure figure={fig('unavailable')} now={SAMPLE_NOW} />
        <LedgerFigure figure={fig('coefficient')} now={SAMPLE_NOW} inspectHref="#inspect" />
        <LedgerFigureSkeleton label="Loading example" />
      </div>,
    );
    expect(container.textContent).toContain('Restated: sample correction note');
    expect(container.textContent).toContain('Does not apply to this period');
    expect(container.textContent).toContain('Figure unavailable. See the last published Ledger');
    // No confidence level: `ledgerFigureSchema.ci` carries no level and `quality.confidence_bps`
    // is configurable, so stating 95% would be a hand-typed statistic (X11).
    expect(container.textContent).toContain('CI 0.40–0.60');
    expect(container.textContent).not.toContain('95%');
    expect(screen.getByRole('link', { name: /Inspect/ })).toBeTruthy();
    await expectNoAxeViolations(container);
  });

  it('treats a live figure with no value as unavailable rather than blank', () => {
    const blank: LedgerFigureData = { ...fig('count'), value: undefined as never };
    const html = renderToStaticMarkup(<LedgerFigure figure={{ ...blank }} now={SAMPLE_NOW} />);
    expect(html).toContain('data-state="unavailable"');
  });

  it('inline figures use phrasing content only (valid inside a paragraph)', () => {
    const html = renderToStaticMarkup(
      <p>
        Rate: <LedgerFigure figure={fig('ratio')} size="inline" now={SAMPLE_NOW} />
      </p>,
    );
    expect(html).not.toMatch(/<div|<details/);
    expect(html).toContain('12.3%');
  });

  it('formats each value kind', () => {
    expect(formatLedgerValue({ kind: 'count', int: '1234' })?.text).toBe('1,234');
    expect(formatLedgerValue({ kind: 'ratio_bps', int: '9420' })?.text).toBe('94.2%');
    expect(formatLedgerValue({ kind: 'money_minor', int: '4500', currency: 'GBP' })?.text).toBe(
      '£45.00',
    );
    expect(formatLedgerValue({ kind: 'seconds', int: '840' })?.text).toBe('14 min');
    expect(formatLedgerValue({ kind: 'days', dec: '1' })).toEqual({ text: '1', unit: 'day' });
    expect(formatLedgerValue({ kind: 'coefficient', dec: '0.5' })?.text).toBe('0.50');
    expect(formatLedgerValue({ kind: 'money_minor', int: '4500' })).toBeNull();
    expect(formatLedgerValue(undefined)).toBeNull();
  });
});

describe('MoneyAmount', () => {
  it('renders tabular money with a machine-readable value and spoken unit', async () => {
    const { container } = render(<MoneyAmount amountMinor="6000" currency="GBP" per="hour" />);
    const data = container.querySelector('data')!;
    expect(data.getAttribute('value')).toBe('6000 GBP');
    expect(data.className).toContain('pa-mono');
    expect(data.textContent).toBe('£60.00/h per hour');
    await expectNoAxeViolations(container);
  });
  it('accepts bigint', () => {
    const html = renderToStaticMarkup(
      <MoneyAmount amountMinor={123456789012345678901n} currency="EUR" />,
    );
    expect(html).toContain('€1,234,567,890,123,456,789.01');
  });
});

describe('StandingBadge', () => {
  const all: StandingStatus[] = ['good_standing', 'notice', 'review', 'restricted'];
  it('gives each state its own text and glyph, never colour alone', async () => {
    const { container } = render(
      <div>
        {all.map((s) => (
          <StandingBadge key={s} status={s} />
        ))}
        {all.map((s) => (
          <StandingBadge key={`d-${s}`} status={s} variant="dot" />
        ))}
      </div>,
    );
    for (const text of [
      'Good Standing',
      'Notice period running',
      'Account review open',
      'Some access restricted',
    ]) {
      expect(screen.getAllByText(text).length).toBe(2);
    }
    const glyphs = new Set([...container.querySelectorAll('.pa-chip svg')].map((s) => s.innerHTML));
    expect(glyphs.size).toBe(4);
    await expectNoAxeViolations(container);
  });
  it('picks the most severe state (restricted > review > notice > good_standing)', () => {
    expect(mostSevereStanding(['notice', 'review'])).toBe('review');
    expect(mostSevereStanding(['good_standing', 'restricted', 'notice'])).toBe('restricted');
    expect(mostSevereStanding([])).toBe('good_standing');
  });
});

describe('PayLineTable', () => {
  it('renders typed lines, notes, held rows and query links', async () => {
    const { container } = render(
      <PayLineTable
        caption="Sample lines"
        lines={samplePayLines}
        subtotal={{ label: 'Subtotal', amountMinor: '19200', currency: 'GBP' }}
      />,
    );
    expect(screen.getByRole('table', { name: 'Sample lines' })).toBeTruthy();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Date',
      'Line type',
      'Item',
      'Estimate',
      'Logged',
      'Paid time',
      'Rate',
      'Amount',
      'Actions',
    ]);
    expect(container.querySelectorAll('tr.pa-payline').length).toBe(4);
    expect(container.querySelector('tr.pa-payline--held')?.textContent).toContain('Held aside');
    expect(screen.getByText('Paid qualification')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Query this line: BR-SAMPLE1' })).toBeTruthy();
    expect(container.textContent).toContain('£192.00');
    expect(container.textContent).toContain('1 h 12 min');
    await expectNoAxeViolations(container);
  });
});

describe('TermsChipRow and WorkLogMeter', () => {
  it('terms open their definitions without JS (details/summary)', async () => {
    const { container } = render(
      <TermsChipRow
        terms={[
          { id: 'a', label: 'Rate Lock', definition: 'Sample definition', href: '#p' },
          { id: 'b', label: 'Notice: shorter than standard', tone: 'notice' },
        ]}
      />,
    );
    expect(container.querySelectorAll('details').length).toBe(1);
    expect(container.querySelector('.pa-term--notice')).toBeTruthy();
    await expectNoAxeViolations(container);
  });
  it('is a calm meter with a text value; over-estimate is still paid', async () => {
    const { container } = render(
      <WorkLogMeter elapsedSeconds={24 * 60} estimate={{ minSeconds: 720, maxSeconds: 1080 }} />,
    );
    const meter = screen.getByRole('meter');
    expect(meter.getAttribute('aria-valuenow')).toBe('24');
    expect(meter.getAttribute('aria-valuetext')).toBe(
      '24 minutes, estimate 12 to 18, over estimate, still paid',
    );
    expect(screen.getByText('Over estimate: still paid')).toBeTruthy();
    expect(container.innerHTML).not.toMatch(/restricted/);
    await expectNoAxeViolations(container);
  });
});
