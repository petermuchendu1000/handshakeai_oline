/**
 * Sample data for the gallery and tests. Every value is an obviously labelled sample:
 * nothing here is a real statistic, figure, client, practitioner or claim.
 */
import type { LedgerFigureData } from '../product/LedgerFigure';
import type { PayLine } from '../product/PayLine';
import type { Step } from '../components/Stepper';

const base = {
  component: 'primary',
  isForecast: false,
  period: { type: 'quarter' as const, start: '2026-07-01', end: '2026-09-30' },
  href: '/ledger/sample-figure',
};

export const SAMPLE_AS_OF = '2026-10-01T00:00:00Z';
/** Fixed "now" so the gallery and screenshots are deterministic. */
export const SAMPLE_NOW = new Date('2026-10-08T12:00:00Z');

export const sampleFigures: Record<string, LedgerFigureData> = {
  count: {
    ...base,
    key: 'LG-SAMPLE-COUNT',
    slug: 'sample-count',
    name: 'Sample count figure',
    state: 'published',
    value: { kind: 'count', int: '1234' },
    n: 1234,
    asOf: SAMPLE_AS_OF,
    definition: {
      versionId: 'mdv_sample_count_v1',
      versionNo: 1,
      plain:
        'Sample definition text. A real figure states exactly what is counted, over which period, and what is excluded.',
    },
  },
  ratio: {
    ...base,
    key: 'LG-SAMPLE-RATE',
    slug: 'sample-rate',
    name: 'Sample rate figure',
    state: 'live',
    value: { kind: 'ratio_bps', int: '1230' },
    n: 100,
    asOf: SAMPLE_AS_OF,
    definition: {
      versionId: 'mdv_sample_rate_v2',
      versionNo: 2,
      plain: 'Sample definition text for a rate: numerator, denominator and period.',
    },
  },
  money: {
    ...base,
    key: 'LG-SAMPLE-PAY',
    slug: 'sample-pay',
    name: 'Sample hourly pay figure',
    state: 'published',
    value: { kind: 'money_minor_per_hour', int: '1234', currency: 'GBP' },
    n: 50,
    asOf: SAMPLE_AS_OF,
    definition: {
      versionId: 'mdv_sample_pay_v1',
      versionNo: 1,
      plain: 'Sample definition text for a pay figure, including which required time is counted.',
    },
  },
  coefficient: {
    ...base,
    key: 'LG-SAMPLE-AGREEMENT',
    slug: 'sample-agreement',
    name: 'Sample agreement coefficient',
    state: 'live',
    value: { kind: 'coefficient', dec: '0.5' },
    ci: { low: '0.40', high: '0.60' },
    n: 40,
    asOf: SAMPLE_AS_OF,
    definition: {
      versionId: 'mdv_sample_agreement_v1',
      versionNo: 1,
      plain:
        'Sample definition text for an agreement statistic and the method version it is computed under.',
    },
  },
  preLive: {
    ...base,
    key: 'LG-SAMPLE-PRELIVE',
    slug: 'sample-prelive',
    name: 'Sample figure before first publication',
    state: 'pre_live',
    // The contract's format is `YYYY-Q[1-4]` (ledgerFigureSchema); the "(sample)" marker belongs in the name.
    firstPublicationQuarter: '2027-Q1',
    definition: {
      versionId: 'mdv_sample_prelive_v1',
      versionNo: 1,
      plain:
        'Sample definition shown before the first publication, so readers know what will be measured.',
    },
  },
  suppressed: {
    ...base,
    key: 'LG-SAMPLE-SMALL',
    slug: 'sample-small',
    name: 'Sample figure with too few cases',
    state: 'suppressed',
    kThreshold: 30,
    asOf: SAMPLE_AS_OF,
    definition: {
      versionId: 'mdv_sample_small_v1',
      versionNo: 1,
      plain: 'Sample definition. Below the minimum cell size the value is withheld.',
    },
  },
  stale: {
    ...base,
    key: 'LG-SAMPLE-OLD',
    slug: 'sample-old',
    name: 'Sample figure older than one quarter',
    state: 'published',
    value: { kind: 'days', dec: '4.5' },
    n: 60,
    asOf: '2026-04-01T00:00:00Z',
    definition: {
      versionId: 'mdv_sample_old_v1',
      versionNo: 1,
      plain: 'Sample definition for a duration in days.',
    },
  },
  restated: {
    ...base,
    key: 'LG-SAMPLE-RESTATED',
    slug: 'sample-restated',
    name: 'Sample restated figure',
    state: 'restated',
    value: { kind: 'ratio_bps', int: '4560' },
    n: 200,
    asOf: SAMPLE_AS_OF,
    restatement: { id: 'rsm_sample', reason: 'sample correction note' },
    definition: {
      versionId: 'mdv_sample_restated_v1',
      versionNo: 1,
      plain: 'Sample definition for a restated figure.',
    },
  },
  notApplicable: {
    ...base,
    key: 'LG-SAMPLE-NA',
    slug: 'sample-na',
    name: 'Sample figure that does not apply',
    state: 'not_applicable',
    asOf: SAMPLE_AS_OF,
    definition: {
      versionId: 'mdv_sample_na_v1',
      versionNo: 1,
      plain: 'Sample definition for a figure that has no value in this period.',
    },
  },
  unavailable: {
    ...base,
    key: 'LG-SAMPLE-DOWN',
    slug: 'sample-down',
    name: 'Sample figure while the Ledger is unreachable',
    state: 'unavailable',
    definition: { versionId: 'mdv_sample_down_v1', versionNo: 1, plain: 'Sample definition.' },
  },
};

export const samplePayLines: PayLine[] = [
  {
    id: 'pl_sample_1',
    date: '2026-10-01',
    lineType: 'brief_time',
    item: { ref: 'BR-SAMPLE1', title: 'Sample brief title', href: '#sample-brief' },
    estimate: { minSeconds: 2400, maxSeconds: 3000 },
    loggedSeconds: 2700,
    paidSeconds: 2700,
    rate: { amountMinor: '6000', currency: 'GBP', unit: 'hour' },
    amount: { amountMinor: '4500', currency: 'GBP' },
    queryHref: '#query-sample-1',
  },
  {
    id: 'pl_sample_2',
    date: '2026-10-02',
    lineType: 'qualification_time',
    item: { ref: 'QL-SAMPLE2', title: 'Sample paid qualification' },
    estimate: { minSeconds: 2400, maxSeconds: 3000 },
    loggedSeconds: 4320,
    paidSeconds: 4320,
    rate: { amountMinor: '6000', currency: 'GBP', unit: 'hour' },
    amount: { amountMinor: '7200', currency: 'GBP' },
    note: 'Sample rule note: paid actual time (estimate 40–50 min; logged 72 min; cap 90 min).',
    queryHref: '#query-sample-2',
  },
  {
    id: 'pl_sample_3',
    date: '2026-10-03',
    lineType: 'adjustment_credit',
    item: { title: 'Sample adjustment' },
    amount: { amountMinor: '500', currency: 'GBP' },
    note: 'Sample reason: edited time, by you, 3 Oct.',
    queryHref: '#query-sample-3',
  },
  {
    id: 'pl_sample_4',
    date: '2026-10-04',
    lineType: 'brief_time',
    held: true,
    item: { ref: 'BR-SAMPLE4', title: 'Sample brief under review' },
    loggedSeconds: 1800,
    paidSeconds: 1800,
    rate: { amountMinor: '6000', currency: 'GBP', unit: 'hour' },
    amount: { amountMinor: '3000', currency: 'GBP' },
    note: 'Sample: held aside while review RV-SAMPLE is open. Releases if the review finds in your favour.',
  },
];

export const sampleSteps: Step[] = [
  {
    id: 's1',
    name: 'Confirm your details',
    status: 'done',
    required: true,
    effort: 'About 3 min',
    pay: { paid: false, label: 'Unpaid · under 2 min' },
    reuse: 'Sample: done for a previous application on 12 Sep',
  },
  {
    id: 's2',
    name: 'Add your credentials',
    status: 'in_progress',
    required: true,
    effort: 'About 5 min',
    pay: { paid: false, label: 'Unpaid · under 2 min' },
    current: true,
    href: '#step-2',
  },
  {
    id: 's3',
    name: 'Take the paid qualification',
    status: 'not_started',
    required: true,
    effort: '20–30 min',
    pay: { paid: true, label: 'Paid · sample rate' },
    href: '#step-3',
  },
  {
    id: 's4',
    name: 'Book a screening conversation',
    status: 'locked',
    required: false,
    effort: 'About 2 min',
    pay: { paid: false, label: 'Unpaid · under 2 min' },
  },
  {
    id: 's5',
    name: 'Check your eligibility',
    status: 'attention',
    required: true,
    effort: 'About 2 min',
    pay: { paid: false, label: 'Unpaid · under 2 min' },
    href: '#step-5',
  },
];
