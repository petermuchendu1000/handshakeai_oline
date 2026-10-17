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
