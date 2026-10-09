/**
 * Release-authored first versions (22 §2.2, S-24..S-30): the template content in code becomes version 1 of each
 * type's email and in-app template at the release sync, linted by the A-30 rules. Versions that pass are submitted
 * (`in_review`); a comms editor (Legal for rights templates) publishes them, so a second person always approves
 * (COM-12). Push and SMS templates are v1 behind comms.push / comms.sms and are not installed [decided in build].
 */
import { isRightsType, type CatalogueType } from './catalogue';
import { lintResultJson, lintTemplate, LINT_RULE_VERSION, type LintResult } from './lint';
import { canonicalJson, sha256Hex, type FactSpecRow } from './render';
import { KNOWN_ROUTES } from './routes';
import { contentVariables, TEMPLATE_CONTENT } from './template-content';

export const RELEASE_AUTHOR = '00000000-0000-0000-0000-000000000000';

export interface ReleaseTemplate {
  readonly typeKey: string;
  readonly channel: 'email' | 'in_app';
  readonly shellKey: 'email_paper' | 'email_lab_dark' | 'email_digest' | 'in_app_card';
  readonly isRights: boolean;
  readonly subject: string | null;
  readonly preheader: string | null;
  readonly headline: string;
  readonly bodySource: string;
  readonly factsSpec: readonly FactSpecRow[];
  readonly factsQuery: string;
  readonly ctaLabel: string;
  readonly ctaRoute: string;
  readonly declaredVariables: Record<string, string>;
  readonly lint: LintResult;
  readonly lintJson: Record<string, unknown>;
  readonly lintRuleVersion: number;
  /** The hash comms.SubmitTemplateVersion computes; null when lint has errors (the version stays a draft). */
  readonly contentSha256: string | null;
}

/** The content hash of a version, exactly as SubmitTemplateVersion freezes it. */
export function versionContentJson(v: { subject: string | null; preheader: string | null; headline: string | null; bodySource: string; factsSpec: unknown; factsQuery: string; ctaLabel: string | null; ctaRoute: string | null; declaredVariables: unknown; copyGateKeys: readonly string[]; locale: string }): string {
  return canonicalJson({ subject: v.subject, preheader: v.preheader, headline: v.headline, body: v.bodySource, facts: v.factsSpec, facts_query: v.factsQuery, cta_label: v.ctaLabel, cta_route: v.ctaRoute, declared: v.declaredVariables, gates: v.copyGateKeys, locale: v.locale });
}

export async function releaseTemplatesFor(t: CatalogueType): Promise<ReleaseTemplate[]> {
  const content = TEMPLATE_CONTENT[t.key];
  if (!content) return [];
  const out: ReleaseTemplate[] = [];
  for (const channel of ['email', 'in_app'] as const) {
    if (!t.allowedChannels.includes(channel)) continue;
    const factsSpec: FactSpecRow[] = content.facts.map(([label, variable, format]) => (format ? { label, variable, format } : { label, variable }));
    const declaredVariables = contentVariables(content);
    const subject = channel === 'email' ? content.subject : null;
    const preheader = channel === 'email' ? content.preheader : null;
    const lint = lintTemplate(
      { channel, subject, preheader, headline: content.headline, body: content.body, factsSpec, ctaLabel: content.cta, ctaRoute: content.route, declaredVariables, copyGateKeys: [] },
      { type: t, knownRoutes: KNOWN_ROUTES },
    );
    const contentSha256 =
      lint.status === 'errors'
        ? null
        : await sha256Hex(versionContentJson({ subject, preheader, headline: content.headline, bodySource: content.body, factsSpec, factsQuery: t.factsQuery, ctaLabel: content.cta, ctaRoute: content.route, declaredVariables, copyGateKeys: [], locale: 'en' }));
    out.push({
      typeKey: t.key,
      channel,
      shellKey: channel === 'in_app' ? 'in_app_card' : t.key === 'comms.digest' ? 'email_digest' : t.audience === 'lab_member' ? 'email_lab_dark' : 'email_paper',
      isRights: isRightsType(t),
      subject,
      preheader,
      headline: content.headline,
      bodySource: content.body,
      factsSpec,
      factsQuery: t.factsQuery,
      ctaLabel: content.cta,
      ctaRoute: content.route,
      declaredVariables,
      lint,
      lintJson: lintResultJson(lint),
      lintRuleVersion: LINT_RULE_VERSION,
      contentSha256,
    });
  }
  return out;
}
