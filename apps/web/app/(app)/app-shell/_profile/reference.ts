/**
 * Option lists for module 11's forms, labelled by the runtime's CLDR data (Intl.DisplayNames), so no names are
 * hand-written. Countries are ISO 3166-1 alpha-2; languages ISO 639-1. The commands validate every value
 * (languages against `platform.languages`, which 26 seeds), so a list here never widens what is accepted.
 */
import type { SelectOption } from '@pantheons/ui';

const COUNTRY_CODES =
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' ');

const LANGUAGE_CODES =
  'af am ar az be bg bn bs ca cs cy da de el en es et eu fa fi fil fr ga gl gu he hi hr hu hy id is it ja ka kk km kn ko ky lo lt lv mk ml mn mr ms mt my nb ne nl pa pl ps pt ro ru si sk sl so sq sr sv sw ta te th tr uk ur uz vi yo zh zu'.split(' ');

function sorted(options: SelectOption[]): SelectOption[] {
  return options.sort((a, b) => a.label.localeCompare(b.label, 'en'));
}

let countries: SelectOption[] | undefined;
export function countryOptions(): readonly SelectOption[] {
  if (countries) return countries;
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  countries = sorted(COUNTRY_CODES.map((code) => ({ value: code, label: names.of(code) ?? code })));
  return countries;
}

export function countryName(code: string | null): string | null {
  if (!code) return null;
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code.slice(0, 2)) ?? code;
  } catch {
    return code;
  }
}

let languages: SelectOption[] | undefined;
export function languageOptions(): readonly SelectOption[] {
  if (languages) return languages;
  const names = new Intl.DisplayNames(['en'], { type: 'language' });
  languages = sorted(LANGUAGE_CODES.map((code) => ({ value: code, label: names.of(code) ?? code })));
  return languages;
}

export function languageName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

let zones: SelectOption[] | undefined;
export function timeZoneOptions(): readonly SelectOption[] {
  zones ??= Intl.supportedValuesOf('timeZone').map((z) => ({ value: z, label: z.replaceAll('_', ' ') }));
  return zones;
}

let currencies: SelectOption[] | undefined;
export function currencyOptions(): readonly SelectOption[] {
  if (currencies) return currencies;
  const names = new Intl.DisplayNames(['en'], { type: 'currency' });
  currencies = Intl.supportedValuesOf('currency').map((c) => ({ value: c, label: `${c} · ${names.of(c) ?? c}` }));
  return currencies;
}

/** Minor units → a decimal string for the rate input (two decimals unless the currency has none). */
export function minorToInput(amountMinor: string, currency: string): string {
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  if (digits === 0) return amountMinor;
  const padded = amountMinor.padStart(digits + 1, '0');
  return `${padded.slice(0, -digits)}.${padded.slice(-digits)}`;
}

/** "12.50" → "1250" for the currency's minor units; null when the text is not an amount. */
export function inputToMinor(text: string, currency: string): string | null {
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  const m = /^(\d{1,13})(?:\.(\d+))?$/.exec(text.trim());
  if (!m) return null;
  const frac = (m[2] ?? '').padEnd(digits, '0');
  if (frac.length > digits) return null;
  return BigInt(`${m[1]}${frac}`).toString();
}
