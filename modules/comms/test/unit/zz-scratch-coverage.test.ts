import { test } from 'vitest';
import { CATALOGUE_ROWS } from '../../src/domain/catalogue.generated';
import { TEMPLATE_CONTENT } from '../../src/domain/template-content';
import { releaseTemplatesFor } from '../../src/domain/release-templates';
import { isRightsType } from '../../src/domain/catalogue';

test('scratch coverage', async () => {
  const have: string[] = [];
  const missing: string[] = [];
  for (const t of CATALOGUE_ROWS) (TEMPLATE_CONTENT[t.key] ? have : missing).push(t.key);
  console.log('types', CATALOGUE_ROWS.length, 'with copy', have.length, 'without', missing.length);

  let installs = 0;
  const lintErrors: string[] = [];
  const lintWarn: string[] = [];
  for (const t of CATALOGUE_ROWS) {
    for (const rt of await releaseTemplatesFor(t)) {
      installs++;
      if (rt.lint.status === 'errors') lintErrors.push(`${rt.typeKey}/${rt.channel}: ${JSON.stringify(rt.lint)}`);
      else if (rt.lint.status === 'warnings') lintWarn.push(`${rt.typeKey}/${rt.channel}`);
    }
  }
  console.log('rows that would install:', installs, 'lint errors:', lintErrors.length, 'warnings:', lintWarn.length);
  for (const e of lintErrors.slice(0, 25)) console.log('  ERR', e);
  for (const e of lintWarn.slice(0, 25)) console.log('  WARN', e);
  console.log('--- MISSING COPY ---');
  for (const k of missing) {
    const t = CATALOGUE_ROWS.find((r) => r.key === k)!;
    console.log([k, t.status, t.priorityClass, t.audience, t.allowedChannels.join('+'), isRightsType(t) ? 'RIGHTS' : '-', t.commitments.join(',') || '-'].join(' | '));
  }
});
