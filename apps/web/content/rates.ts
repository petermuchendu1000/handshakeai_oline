/**
 * The posted rate catalogue, parsed once and shared by every page that shows a band.
 *
 * A band is a decision about what a brief will pay, not a measurement of what anyone earned. The
 * Open Ledger's realised figures replace it the moment they exist (C6).
 */
import { BriefRolesSchema, PanelRatesSchema, type BriefRole, type PanelRate, type PanelRates } from './schema';
import json from './panel-rates.json';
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

const catalogue = images as { images: Record<string, BriefImage> };

/**
 * The photograph for a role, or its field's, or none. A role without one of its own borrows the
 * field's rather than running a stock illustration: every picture on the site is a real
 * photograph of the work, freely licensed, credited to the person who took it.
 */
export function photo(slug: string, fieldSlug: string): { src: string; credit: BriefImage } | null {
  const own = catalogue.images[slug];
  if (own) return { src: `/briefs/${slug}.webp`, credit: own };
  const fallback = rates.roles.find((r) => r.field === fieldSlug && catalogue.images[r.slug]);
  if (!fallback) return null;
  const credit = catalogue.images[fallback.slug];
  return credit ? { src: `/briefs/${fallback.slug}.webp`, credit } : null;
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
