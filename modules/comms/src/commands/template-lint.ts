/** Lints a draft against its type (22 §4.5); shared by SaveTemplateDraft, SubmitTemplateVersion and the drift job. */
import type { DbTransaction } from '@pantheons/kernel';
import { lintResultJson, lintTemplate, type LintResult } from '../domain/lint';
import { KNOWN_ROUTES } from '../domain/routes';
import { typeById } from '../infra/catalogue-repo';
import type { DraftContent } from '../infra/templates-repo';
import type { Channel } from '../domain/catalogue';

export async function lintFor(tx: DbTransaction, typeId: string, channel: Channel, c: Omit<DraftContent, 'lintResult' | 'lintRuleVersion' | 'lintStatus'>): Promise<{ result: LintResult; json: Record<string, unknown> }> {
  const type = await typeById(tx, typeId);
  const result = lintTemplate(
    { channel, subject: c.subject, preheader: c.preheader, headline: c.headline, body: c.bodySource, factsSpec: c.factsSpec, ctaLabel: c.ctaLabel, ctaRoute: c.ctaRoute, declaredVariables: c.declaredVariables, copyGateKeys: c.copyGateKeys },
    {
      type: type ?? { key: 'unknown', audience: 'practitioner', category: 'account', requiredVariables: [], isLockScreenPrivate: false, commitments: [] },
      knownRoutes: KNOWN_ROUTES,
    },
  );
  return { result, json: lintResultJson(result) };
}
