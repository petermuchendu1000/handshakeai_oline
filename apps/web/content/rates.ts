/**
 * The posted rate catalogue, parsed once and shared by every page that shows a band.
 *
 * A band is a decision about what a brief will pay, not a measurement of what anyone earned. The
 * Open Ledger's realised figures replace it the moment they exist (C6).
 */
import {
  BriefRolesSchema,
  PanelRatesSchema,
  PayUnitsSchema,
  type BriefRole,
  type PanelRate,
  type PanelRates,
  type PayUnit,
  type PayUnits,
} from './schema';
import json from './panel-rates.json';
import unitsJson from './pay-units.json';
import images from './brief-images.json';
import fieldWork from './brief-fields.json';
import roleWork from './brief-roles.json';

export const rates: PanelRates = PanelRatesSchema.parse(json);

const SYMBOL: Record<PanelRates['currency'], string> = { USD: '$', GBP: '£', EUR: '€' };

/** "$50", in the catalogue's currency. A figure is formatted here, never typed into copy. */
export function money(amount: number): string {
  return `${SYMBOL[rates.currency]}${amount}`;
}

/** "$120 to $150 an hour". Both ends, always: a ceiling on its own tells a specialist nothing. */
export function band(role: Pick<PanelRate, 'low' | 'high'>): string {
  const unit = SYMBOL[rates.currency];
  return `${unit}${role.low} to ${unit}${role.high} an hour`;
}

export function role(slug: string): PanelRate | undefined {
  return rates.roles.find((r) => r.slug === slug);
}

/* What a brief pays for -------------------------------------------------------------------- */

export const payUnits: PayUnits = PayUnitsSchema.parse(unitsJson);

export type PricedUnit = {
  readonly unit: PayUnit;
  /** "$340", the unit price for this role. */
  readonly price: string;
  /** "1 to 2.5 hours", the estimate the price was built from. */
  readonly estimate: string;
  /** "up to 5 hours", the published cap the overrun top-up runs to. */
  readonly cap: string;
};

/** "2.5 hours", "45 minutes": the way a person says a duration, not the way a database stores it. */
function duration(minutes: number): string {
  if (minutes < 60) return `${minutes} minutes`;
  const hours = minutes / 60;
  const shown = Number.isInteger(hours) ? String(hours) : hours.toFixed(1).replace(/\.0$/, '');
  return `${shown} ${hours === 1 ? 'hour' : 'hours'}`;
}

/**
 * The three units a brief can ask for, priced for one role.
 *
 * The price is the role's hourly midpoint over the estimate's midpoint, which is the same relation
 * `17` states in the other direction: the hourly equivalent of a unit rate is the unit rate times
 * 3600 over the midpoint of the estimate range (`modules/pay/src/domain/pricing.ts`,
 * `hourlyEquivalent`, decided per `35` R-105). So the figure on a card and the figure on a brief
 * are two views of one number, and `payUnitsRoundTrip` in the content tests proves it.
 *
 * Rounded to the nearest $5, as every other figure in this catalogue is.
 */
export function pricedUnits(r: Pick<PanelRate, 'low' | 'high'>): PricedUnit[] {
  const hourlyMid = (r.low + r.high) / 2;
  return payUnits.units.map((unit) => {
    const midMinutes = (unit.minMinutes + unit.maxMinutes) / 2;
    const price = Math.round((hourlyMid * midMinutes) / 60 / 5) * 5;
    return {
      unit,
      price: money(price),
      estimate: `${duration(unit.minMinutes)} to ${duration(unit.maxMinutes)}`,
      cap: duration(unit.maxMinutes * payUnits.overrunCapMultiple),
    };
  });
}

/** The hourly equivalent of a unit price, by `17`'s rule, in whole currency. For the round trip. */
export function hourlyEquivalent(price: number, unit: PayUnit): number {
  return (price * 60 * 2) / (unit.minMinutes + unit.maxMinutes);
}

export function field(slug: string) {
  return rates.fields.find((f) => f.slug === slug);
}

export function rolesInField(fieldSlug: string, except?: string): PanelRate[] {
  return rates.roles.filter((r) => r.field === fieldSlug && r.slug !== except);
}

export type BriefImage = {
  readonly title: string;
  readonly creator: string;
  readonly license: string;
  readonly licenseUrl: string;
  readonly source: string;
};

const catalogue = images as {
  images: Record<string, BriefImage>;
  fields: Record<string, BriefImage>;
};

/**
 * The photograph for a role: its own where the picture is actually of that job, otherwise the
 * one chosen for its field.
 *
 * A keyword search finds a licensed photograph for any term; it does not find a photograph of
 * the work. Reading all 127 at once, about half were of something else, so a role keeps its own
 * only where it was checked by eye, and the twelve field photographs were each picked from a
 * shortlist. An electrical engineer's page carries a substation, never a steam locomotive.
 */
/**
 * Every photograph on the site, once each, for the credits page.
 *
 * Most of these are CC BY, which asks for the title, the author, the source and the licence wherever the work
 * is used. Carrying all four under every brief card was four lines of someone else's paperwork under a rate, so
 * they are collected on one page instead, which is what "reasonable to the medium" means for a site with
 * seventy-seven of them.
 */
export function photographs(): { key: string; src: string; credit: BriefImage }[] {
  // A few titles come out of the source with markup in them ("<div class='fn'> Power Cable</div>"). The title is
  // part of the attribution, so it is kept, but the tags are not part of it.
  const clean = (credit: BriefImage): BriefImage => ({
    ...credit,
    title: credit.title.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
  });
  const rows = [
    ...Object.entries(catalogue.images).map(([slug, credit]) => ({ key: slug, src: `/briefs/${slug}.webp`, credit: clean(credit) })),
    ...Object.entries(catalogue.fields).map(([slug, credit]) => ({ key: `field-${slug}`, src: `/briefs/field-${slug}.webp`, credit: clean(credit) })),
  ];
  return rows.sort((a, b) => a.credit.title.localeCompare(b.credit.title, 'en'));
}

export function photo(slug: string, fieldSlug: string): { src: string; credit: BriefImage } | null {
  const own = catalogue.images[slug];
  if (own) return { src: `/briefs/${slug}.webp`, credit: own };
  const forField = catalogue.fields[fieldSlug];
  return forField ? { src: `/briefs/field-${fieldSlug}.webp`, credit: forField } : null;
}

type FieldWork = {
  readonly stakes: string;
  readonly work: { readonly question: string; readonly standard: string; readonly judge: string };
  readonly tools: string;
  /** How a wrong answer in this field goes wrong, as the end of a sentence. */
  readonly harm: string;
  /** What this work fits around, as the end of a sentence. */
  readonly alongside: string;
  /** The levels a brief in this field accepts, in the header where Handshake lists degrees. */
  readonly education: readonly string[];
};

const work = fieldWork as { fields: Record<string, FieldWork> };

export function fieldBrief(fieldSlug: string): FieldWork | undefined {
  return work.fields[fieldSlug];
}

const roleDetail = BriefRolesSchema.parse(roleWork);

/** What this role actually does: its tools, its workflows, the posts a person in it holds. */
export function roleBrief(slug: string): BriefRole | undefined {
  return roleDetail.roles[slug];
}

/**
 * What a search looks at for a role: the words a specialist would actually type. The role name
 * and its field are not enough. Somebody in the job types the tool they use ("SCADA"), the
 * workflow they run ("switching"), or the title on their own contract ("Attending physician"),
 * and all three are already written down for every role.
 */
export function roleMatches(role: PanelRate, needle: string): boolean {
  if (!needle) return true;
  const detail = roleDetail.roles[role.slug];
  const home = rates.fields.find((f) => f.slug === role.field);
  const haystack = [
    role.name,
    role.bar,
    home?.name ?? '',
    ...(detail ? [...detail.titles, ...detail.tools, ...detail.workflows, detail.domain] : []),
  ]
    .join(' ')
    .toLowerCase();
  return haystack.includes(needle);
}

/** How many roles a page of the board holds: four rows of three, one screen of scroll. */
export const PER_PAGE = 24;

export type RoleQuery = {
  readonly q?: string | undefined;
  readonly field?: string | undefined;
  readonly rate?: string | undefined;
  readonly sort?: string | undefined;
  readonly page?: string | undefined;
};

export type RoleSelection = {
  readonly roles: readonly PanelRate[];
  readonly total: number;
  readonly pages: number;
  readonly current: number;
  readonly field: string;
  readonly floor: number;
  readonly sort: string;
  readonly filtered: boolean;
};

/**
 * The board's whole answer to a query: which roles, in what order, on which page.
 *
 * It lives here rather than in the page so it can be tested against the catalogue. A page number
 * past the end lands on the last page, because an empty grid with a pager above it reads as a
 * fault rather than as the end of the list.
 */
export function selectRoles(query: RoleQuery): RoleSelection {
  const needle = (query.q ?? '').trim().toLowerCase();
  const field = rates.fields.some((f) => f.slug === query.field) ? (query.field ?? '') : '';
  const floor = /^\d+$/.test(query.rate ?? '') ? Number(query.rate) : 0;
  const sort = ['rate', 'rateLow', 'name', 'field'].includes(query.sort ?? '')
    ? (query.sort ?? 'rate')
    : 'rate';
  const asked = Math.max(1, Number(query.page ?? '1') || 1);

  const matched = rates.roles.filter(
    (r) =>
      (!field || r.field === field) && (!floor || r.high >= floor) && roleMatches(r, needle),
  );
  const order = new Map(rates.fields.map((f, i) => [f.slug, i]));
  const sorted = [...matched].sort((a, b) => {
    if (sort === 'rateLow') return a.low - b.low || a.name.localeCompare(b.name);
    if (sort === 'name') return a.name.localeCompare(b.name);
    if (sort === 'field') {
      return (
        (order.get(a.field) ?? 0) - (order.get(b.field) ?? 0) ||
        b.high - a.high ||
        a.name.localeCompare(b.name)
      );
    }
    return b.high - a.high || b.low - a.low || a.name.localeCompare(b.name);
  });
  const pages = Math.max(1, Math.ceil(sorted.length / PER_PAGE));
  const current = Math.min(asked, pages);
  return {
    roles: sorted.slice((current - 1) * PER_PAGE, current * PER_PAGE),
    total: sorted.length,
    pages,
    current,
    field,
    floor,
    sort,
    filtered: Boolean(needle || field || floor),
  };
}
