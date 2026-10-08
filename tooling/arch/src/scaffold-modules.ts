/**
 * `pnpm --filter @pantheons/arch scaffold`: creates the 17 module package skeletons (33 §2.2, §19).
 * Creates missing files only; never overwrites a file that exists. Manifests come from `generate`.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MODULES, REPO_ROOT, moduleDocPath } from './docs.js';

function create(relative: string, content: string): void {
  const path = join(REPO_ROOT, relative);
  if (existsSync(path)) return;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  process.stdout.write(`created ${relative}\n`);
}

for (const m of MODULES) {
  const base = `modules/${m.schema}`;
  const doc = moduleDocPath(m.no).split('/').pop() ?? '';
  const exportsMap: Record<string, string> = { '.': './src/index.ts' };
  if (m.schema === 'platform') exportsMap['./worker'] = './src/worker.ts';
  const pkg = {
    name: `@pantheons/${m.schema}`,
    version: '0.0.0',
    private: true,
    type: 'module',
    description: `Module ${m.no} (docs/architecture/${doc})`,
    exports: exportsMap,
    scripts: {
      typecheck: 'tsc -p tsconfig.json',
      lint: 'eslint .',
      'test:unit': 'vitest run',
    },
    dependencies: {
      '@pantheons/contracts': 'workspace:*',
      '@pantheons/db': 'workspace:*',
      '@pantheons/kernel': 'workspace:*',
      '@pantheons/lexicon': 'workspace:*',
      '@pantheons/observability': 'workspace:*',
      'server-only': '0.0.1',
      zod: '4.6.5',
    },
    devDependencies: {
      '@pantheons/eslint-config': 'workspace:*',
      '@pantheons/testing': 'workspace:*',
      '@pantheons/tsconfig': 'workspace:*',
      '@pantheons/vitest-config': 'workspace:*',
      '@types/node': '22.20.5',
      eslint: '9.39.5',
      'fast-check': '4.10.2',
      typescript: '5.9.3',
      vitest: '5.0.3',
    },
  };
  create(`${base}/package.json`, `${JSON.stringify(pkg, null, 2)}\n`);
  create(`${base}/tsconfig.json`, `${JSON.stringify({ extends: '@pantheons/tsconfig/library.json', include: ['src', 'test', '*.js'] }, null, 2)}\n`);
  create(`${base}/eslint.config.js`, "import { pantheons } from '@pantheons/eslint-config';\n\nexport default pantheons({ packageKind: 'module' });\n");
  create(`${base}/vitest.config.js`, "import { unitConfig } from '@pantheons/vitest-config';\n\nexport default unitConfig();\n");
  create(
    `${base}/src/index.ts`,
    [
      `/**`,
      ` * @pantheons/${m.schema}: module ${m.no}. Registration surface for the composition root ONLY`,
      ` * (apps/web/src/server/composition.ts). Other modules import @pantheons/contracts/${m.schema}, never this package.`,
      ` */`,
      "import 'server-only';",
      '',
      "export { manifest } from './manifest';",
      '',
    ].join('\n'),
  );
  if (m.schema === 'platform') {
    create(
      `${base}/src/worker.ts`,
      [
        '/**',
        ' * @pantheons/platform/worker: the only module entry the jobs Worker may import (33 §2.3, dependency-cruiser',
        " * rule jobs-worker-thin). No 'server-only' here: the jobs Worker bundles for workerd, not React server components.",
        ' * It exposes Platform\'s job and queue names for the cron relay, the dispatcher and the queue consumers.',
        ' */',
        "import { manifest } from './manifest';",
        '',
        'export const platformJobs = manifest.jobs;',
        '',
      ].join('\n'),
    );
  }
  for (const dir of ['src/commands', 'src/queries', 'src/domain', 'src/infra', 'test/unit', 'test/property', 'test/contract', 'test/integration', 'test/fixtures']) {
    create(`${base}/${dir}/.gitkeep`, '');
  }
  create(
    `${base}/test/unit/manifest.test.ts`,
    [
      "import { SCHEMAS } from '@pantheons/kernel';",
      `import { events } from '@pantheons/contracts/${m.schema}';`,
      "import { describe, expect, test } from 'vitest';",
      "import { manifest } from '../../src/manifest';",
      '',
      `describe('${m.schema} manifest', () => {`,
      `  test('names module ${m.no} and its document', () => {`,
      `    expect(manifest.schema).toBe('${m.schema}');`,
      `    expect(SCHEMAS).toContain(manifest.schema);`,
      `    expect(manifest.moduleNumber).toBe(${m.no});`,
      '  });',
      '',
      "  test('publishes exactly the events its contract declares (31 §3)', () => {",
      '    expect(manifest.publishes.map((e) => `${e.type}@${e.version}`)).toEqual(events.map((e) => `${e.type}@${e.version}`));',
      '  });',
      '',
      `  test('commands and queries are qualified with the module schema', () => {`,
      `    for (const c of manifest.commands) expect(c.name.startsWith('${m.schema}.')).toBe(true);`,
      `    for (const q of manifest.queries) expect(q.name.startsWith('${m.schema}.')).toBe(true);`,
      '  });',
      '});',
      '',
    ].join('\n'),
  );
}
