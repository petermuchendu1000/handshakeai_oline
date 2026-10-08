/**
 * `pnpm contracts:write` writes packages/contracts/schemas/events/<type>.v<n>.json (zod's JSON Schema
 * output) and `pnpm contracts:check` diffs them against the committed files (33 §7.5). Removing or
 * renaming a field, narrowing a type or making a field required is breaking and needs a new version.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { allEvents } from '../src/index';

const dir = fileURLToPath(new URL('../schemas/events/', import.meta.url));
const check = process.argv.includes('--check');
mkdirSync(dir, { recursive: true });
const expected = new Map<string, string>();
for (const e of allEvents) {
  const schema = z.toJSONSchema(e.payload, { io: 'input', unrepresentable: 'any' });
  expected.set(`${e.type}.v${e.version}.json`, `${JSON.stringify({ type: e.type, version: e.version, payload: schema }, null, 2)}\n`);
}
let drift = 0;
if (check) {
  const present = new Set(readdirSync(dir));
  for (const [file, content] of expected) {
    if (!present.has(file)) {
      process.stdout.write(`missing snapshot ${file}\n`);
      drift += 1;
    } else if (readFileSync(join(dir, file), 'utf8') !== content) {
      process.stdout.write(`changed ${file}\n`);
      drift += 1;
    }
  }
  for (const file of present) if (!expected.has(file)) process.stdout.write(`snapshot without an event: ${file}\n`);
  process.exitCode = drift > 0 ? 1 : 0;
} else {
  for (const [file, content] of expected) writeFileSync(join(dir, file), content);
  process.stdout.write(`wrote ${expected.size} event schema snapshots\n`);
}
