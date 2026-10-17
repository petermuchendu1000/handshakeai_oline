/**
 * Message catalogue for module 11's pages (E-02–E-04, E-06–E-10, E-47, A-04), keys `<pageId>.<section>.<name>` and
 * `component.<name>.<key>` (00 §13), in `apps/web/messages/en/profile.json`. The shared loader
 * (`src/i18n/messages.ts`) does not import this catalogue yet, so the module's pages use this wrapper (precedent:
 * `app/(auth)/_lib/messages.ts`). `{name}` placeholders are filled by `t(key, values)`.
 */
import en from '../../../../messages/en/profile.json';

export type ProfileMessageKey = keyof typeof en;

export function t(key: ProfileMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (m, name: string) => (name in values ? String(values[name]) : m));
}

export function hasKey(key: string): key is ProfileMessageKey {
  return key in en;
}

/** For keys built from data (codes, enum values); an unknown key falls back to `fallback`. */
export function tDynamic(key: string, fallback: ProfileMessageKey, values: Readonly<Record<string, string | number>> = {}): string {
  return hasKey(key) ? t(key, values) : t(fallback, values);
}

/** The text for an error code from a command or query (`errors.<CODE>`), or the generic text with the reference. */
export function errorText(code: string, ref: string | null): string {
  return hasKey(`errors.${code}`) ? t(`errors.${code}` as ProfileMessageKey) : t('component.profileError.generic', { ref: ref ?? '–' });
}

/** SHA-256 (hex) of the exact copy shown, recorded with declarations and consents (E-08, E-10). */
export async function copyHash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
