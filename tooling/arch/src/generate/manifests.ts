/**
 * Builds each module's manifest data from its document and the 31 §3 registry.
 */
import { readdirSync } from 'node:fs';
import { KERNEL_COMMANDS } from '@pantheons/kernel';
import { ARCH_DIR, EVENT_NAME, MODULES, readDoc, type ModuleSchema } from '../docs.js';
import { readCommands, readConsumed, readFlags, readJobs, readPages, readParameterTokens, readPermissions, readQueries, tableNames, type DocCommand } from './module-doc.js';
import type { RegistryEvent } from './registry.js';

export interface ManifestData {
  schema: ModuleSchema;
  moduleNumber: number;
  status: 'skeleton';
  document: string;
  commands: { name: string; kernel: boolean; job: boolean; consequential: boolean; reasonFamily: string | null; calls: string[]; pages: string[] }[];
  queries: { name: string; pages: string[] }[];
  publishes: { type: string; version: number; auditOnly: boolean }[];
  consumes: { type: string; version: number; handler: string | null }[];
  jobs: { name: string; trigger: string; critical: boolean }[];
  flags: { key: string; kind: 'release' | 'kill_switch' | 'experiment' | 'ops' | null }[];
  parameters: { owns: string[]; reads: string[] };
  permissions: string[];
  pages: { primary: string[]; contributes: string[] };
}

const KERNEL_BY_NAME = new Map<string, string>(
  Object.entries(KERNEL_COMMANDS).flatMap(([schema, names]) => names.map((n) => [n, `${schema}.${n}`] as const)),
);

function callsOf(command: DocCommand, own: ModuleSchema, commandsBySchema: ReadonlyMap<ModuleSchema, ReadonlySet<string>>): string[] {
  const calls = new Set<string>();
  for (const m of command.callsText.matchAll(/\b([a-z]+)\.([A-Z][A-Za-z0-9]+)/g)) {
    const schema = m[1] as ModuleSchema;
    const qualified = `${schema}.${m[2]}`;
    if (schema !== own && commandsBySchema.get(schema)?.has(qualified)) calls.add(qualified);
  }
  for (const m of command.callsText.matchAll(/(?<![.\w])([A-Z][A-Za-z]+)\b/g)) {
    const kernel = KERNEL_BY_NAME.get(m[1] ?? '');
    if (kernel && !kernel.startsWith(`${own}.`)) calls.add(kernel);
  }
  return [...calls].sort();
}

export function urgentEvents(): Set<string> {
  const line = readDoc(26)
    .split('\n')
    .find((l) => l.startsWith('2. **Nudge.**'));
  return new Set([...(line ?? '').matchAll(/`([a-z_]+\.[a-z_]+\.[a-z_]+)`/g)].map((m) => m[1] ?? '').filter((t) => EVENT_NAME.test(t)));
}

export function buildManifests(registry: readonly RegistryEvent[]): ManifestData[] {
  const docCommands = new Map(MODULES.map((m) => [m.schema, readCommands(m.no, m.schema)] as const));
  const commandsBySchema = new Map(MODULES.map((m) => [m.schema, new Set((docCommands.get(m.schema) ?? []).map((c) => c.name))] as const));
  const jobsBySchema = new Map(MODULES.map((m) => [m.schema, readJobs(m.no)] as const));
  const flags = readFlags();
  const exclude = new Set<string>([
    ...[...jobsBySchema.values()].flat().map((j) => j.name),
    ...[...flags.values()].flatMap((map) => [...map.keys()]),
    ...tableNames(),
  ]);
  for (const m of MODULES) for (const c of readConsumed(m.no)) if (c.handler) exclude.add(c.handler);

  // Parameters: collect from every module document plus the cross-cutting documents that declare them.
  const paramDocs = [...MODULES.map((m) => ({ schema: m.schema as ModuleSchema | null, text: readDoc(m.no) })), { schema: null, text: readDoc('33_observability_testing_devops.md') }, { schema: null, text: readDoc('31_audit_ledger_events_jobs.md') }];
  const tokensByDoc = paramDocs.map((d) => ({ schema: d.schema, tokens: readParameterTokens(d.text, exclude) }));
  const allTokens = new Set(tokensByDoc.flatMap((d) => [...d.tokens]));
  const registryVersion = new Map(registry.map((e) => [e.type, e.version]));

  return MODULES.map((m) => {
    const own = tokensByDoc.find((d) => d.schema === m.schema)?.tokens ?? new Set<string>();
    const owns = [...allTokens].filter((k) => (m.schema === 'ops' ? /^C\d+\./.test(k) : k.startsWith(`${m.schema}.`))).sort();
    const reads = [...own].filter((k) => !owns.includes(k)).sort();
    const consumed = readConsumed(m.no).map((c) => ({ type: c.type, version: registryVersion.get(c.type) ?? 1, handler: c.handler }));
    for (const e of registry) {
      if (e.producer === m.schema && e.ownConsumer && !consumed.some((c) => c.type === e.type)) consumed.push({ type: e.type, version: e.version, handler: null });
    }
    return {
      schema: m.schema,
      moduleNumber: m.no,
      status: 'skeleton' as const,
      document: `docs/architecture/${readDocName(m.no)}`,
      commands: (docCommands.get(m.schema) ?? []).map((c) => ({
        name: c.name,
        kernel: c.kernel || KERNEL_BY_NAME.get(c.name.split('.')[1] ?? '') === c.name,
        job: c.job,
        consequential: c.consequential,
        reasonFamily: c.reasonFamily,
        calls: callsOf(c, m.schema, commandsBySchema),
        pages: c.pages,
      })),
      queries: readQueries(m.no, m.schema),
      publishes: registry.filter((e) => e.producer === m.schema).map((e) => ({ type: e.type, version: e.version, auditOnly: e.auditOnly })),
      consumes: consumed,
      jobs: jobsBySchema.get(m.schema) ?? [],
      flags: [...(flags.get(m.schema) ?? new Map()).entries()].map(([key, kind]) => ({ key, kind })).sort((a, b) => a.key.localeCompare(b.key)),
      parameters: { owns, reads },
      permissions: readPermissions(m.no),
      pages: readPages(m.no),
    };
  });
}

function readDocName(no: number): string {
  return readdirSync(ARCH_DIR).find((f) => f.startsWith(`${no}_`)) ?? `${no}.md`;
}

export function renderManifest(data: ManifestData): string {
  return [
    '// GENERATED by tooling/arch (`pnpm --filter @pantheons/arch generate`) from',
    `// ${data.document} (§5.1, §5.2, §5.4, §6, §7, §9), docs/architecture/31_audit_ledger_events_jobs.md §3`,
    '// (published events) and the flag and parameter mentions in the architecture documents.',
    '// Do not edit by hand while the module is a skeleton: change the documents and regenerate.',
    "import { defineManifest } from '@pantheons/kernel';",
    '',
    `export const manifest = defineManifest(${JSON.stringify(data, null, 2)});`,
    '',
  ].join('\n');
}
