/**
 * `pnpm --filter @pantheons/arch generate`: regenerates every artefact derived from the documents.
 *   1. packages/kernel/src/ids/prefixes.generated.ts       (00 §3.2, §3.3)
 *   2. packages/tooling/eslint-plugin-pantheons/src/page-ids.generated.js (blueprint page index)
 *   3. packages/contracts/src/<schema>/events.ts           (31 §3 registry + producers' §5.3 payloads)
 *   4. packages/contracts/src/<schema>/commands.ts, queries.ts (names from each module's §5.1/§5.2)
 *   5. modules/<schema>/src/manifest.ts                    (module docs §5, §6, §7, §9 and 31 §3)
 * Re-runnable: output is deterministic, so a clean `git diff` after running proves no drift.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MODULES, REPO_ROOT } from './docs.js';
import { renderEventsFile, renderNamesFile } from './generate/contracts.js';
import { buildManifests, renderManifest, urgentEvents } from './generate/manifests.js';
import { readEventRegistry } from './generate/registry.js';
import { renderPageIdsModule, readBlueprintPageIds } from './generate/page-ids.js';
import { readPrefixRegistry, renderPrefixModule } from './generate/prefixes.js';

const only = new Set(process.argv.slice(2));
const want = (name: string): boolean => only.size === 0 || only.has(name);

function write(relative: string, content: string): void {
  const path = join(REPO_ROOT, relative);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  process.stdout.write(`wrote ${relative}\n`);
}

if (want('prefixes')) {
  write('packages/kernel/src/ids/prefixes.generated.ts', renderPrefixModule(readPrefixRegistry()));
}
if (want('page-ids')) {
  write('packages/tooling/eslint-plugin-pantheons/src/page-ids.generated.js', renderPageIdsModule(readBlueprintPageIds()));
}

if (want('contracts') || want('manifests')) {
  const registry = readEventRegistry();
  const urgent = urgentEvents();
  const manifests = buildManifests(registry);
  for (const m of MODULES) {
    const data = manifests.find((d) => d.schema === m.schema);
    if (!data) throw new Error(`no manifest for ${m.schema}`);
    if (want('contracts')) {
      const base = `packages/contracts/src/${m.schema}`;
      write(`${base}/events.ts`, renderEventsFile(m.schema, m.no, registry.filter((e) => e.producer === m.schema), urgent));
      write(`${base}/commands.ts`, renderNamesFile('commands', m.schema, m.no, data.commands.map((c) => c.name)));
      write(`${base}/queries.ts`, renderNamesFile('queries', m.schema, m.no, data.queries.map((q) => q.name)));
      const index = join(REPO_ROOT, `${base}/index.ts`);
      if (!existsSync(index)) {
        write(`${base}/index.ts`, [`// @pantheons/contracts/${m.schema}: the only import other modules may use for module ${m.no}.`, "export * from './commands';", "export * from './events';", "export * from './queries';", ''].join('\n'));
      }
    }
    if (want('manifests')) write(`modules/${m.schema}/src/manifest.ts`, renderManifest(data));
  }
}
