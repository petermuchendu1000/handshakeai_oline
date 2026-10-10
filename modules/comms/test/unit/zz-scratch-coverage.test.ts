import { test } from 'vitest';
import { CATALOGUE_ROWS } from '../../src/domain/catalogue.generated';
import { releaseTemplatesFor } from '../../src/domain/release-templates';

test('scratch warn detail', async () => {
  for (const key of ['content.subscription_confirm', 'staffing.waitlist_confirm']) {
    const t = CATALOGUE_ROWS.find((r) => r.key === key)!;
    for (const rt of await releaseTemplatesFor(t)) {
      console.log(key, rt.channel, rt.lint.status, JSON.stringify(rt.lint.findings ?? rt.lint, null, 1));
      console.log('  sha', rt.contentSha256?.slice(0, 12), 'route', rt.ctaRoute, 'declared', JSON.stringify(rt.declaredVariables));
    }
  }
});
