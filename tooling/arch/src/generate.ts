/**
 * `pnpm --filter @pantheons/arch generate`: regenerates every artefact derived from the documents.
 *   1. packages/kernel/src/ids/prefixes.generated.ts       (00 §3.2, §3.3)
 *   2. packages/tooling/eslint-plugin-pantheons/src/page-ids.generated.js (blueprint page index)
 *   3. packages/contracts/src/<schema>/events.ts           (31 §3 registry + producers' §5.3 payloads)
 *   4. packages/contracts/src/<schema>/commands.ts, queries.ts (names from each module's §5.1/§5.2)
 *   5. modules/<schema>/src/manifest.ts                    (module docs §5, §6, §7, §9 and 31 §3)
 * Re-runnable: output is deterministic, so a clean `git diff` after running proves no drift.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { REPO_ROOT } from './docs.js';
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
