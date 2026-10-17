/**
 * `pnpm --filter @pantheons/arch check`: the module-graph checks of 33 §2.5 (layer B5), run against
 * every module's manifest. Errors (checks 1–7, 9, 10, 11, 12, 13) exit 1; warnings (check 8 docs drift, check
 * 10's missing owner contracts, check 11's backlog, polymorphic reads, unguarded nullable reads and the read
 * shapes the scanner cannot name, check 12's backlog, and check 13's backlog and non-literal reason codes) do
 * not.
 * `--json <file>` also writes the findings as JSON for the CI artefact.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { KERNEL_COMMAND_NAMES, PERMISSION_PATTERN, type ModuleManifest } from '@pantheons/kernel';
import { MODULES, REPO_ROOT } from './docs.js';
import { readBlueprintPageIds } from './generate/page-ids.js';
import { reasonCodeFamilies } from './generate/module-doc.js';
import { readEventRegistry } from './generate/registry.js';
import { registeredSubjectTypes, usedSubjectTypes } from './generate/subject-types.js';
import { KNOWN_LOCAL_UPSTREAM_DESCRIPTORS, localUpstreamDescriptors, publishedQueryDescriptors } from './generate/local-descriptors.js';
import { KNOWN_UNDECLARED_PAYLOAD_READS, scanPayloadReads } from './generate/payload-reads.js';
import { KNOWN_UNCATALOGUED_DECISION_ACTIONS, registeredDecisionActions, templatedDecisionActions, usedDecisionActions } from './generate/decision-actions.js';
import { KNOWN_MALFORMED_REASON_CODES, decisionActionFamilies, recordedReasonCodes } from './generate/reason-codes.js';
import { declaredEvents, emitSites, KNOWN_UNDECLARED_EMITTED_KEYS } from './generate/emitted-keys.js';
import { runChecks, type Finding } from './checks.js';

async function loadManifests(): Promise<ModuleManifest[]> {
  const out: ModuleManifest[] = [];
  for (const m of MODULES) {
    const mod = (await import(pathToFileURL(join(REPO_ROOT, `modules/${m.schema}/src/manifest.ts`)).href)) as { manifest: ModuleManifest };
    out.push(mod.manifest);
  }
  return out;
}

const manifests = await loadManifests();
const findings: Finding[] = runChecks(manifests, {
  kernelCommands: KERNEL_COMMAND_NAMES,
  reasonFamilies: reasonCodeFamilies(),
  pageIds: new Set(readBlueprintPageIds()),
  permissionPattern: PERMISSION_PATTERN,
  registry: readEventRegistry(),
  subjectTypes: { registered: registeredSubjectTypes(), used: usedSubjectTypes() },
  upstreamDescriptors: { published: publishedQueryDescriptors(), local: localUpstreamDescriptors(), known: KNOWN_LOCAL_UPSTREAM_DESCRIPTORS },
  payloadReads: { scan: scanPayloadReads(), known: KNOWN_UNDECLARED_PAYLOAD_READS },
  decisionActions: { registered: registeredDecisionActions(), used: usedDecisionActions(), known: KNOWN_UNCATALOGUED_DECISION_ACTIONS, templated: templatedDecisionActions() },
  reasonCodes: { recorded: recordedReasonCodes(), families: decisionActionFamilies(), known: KNOWN_MALFORMED_REASON_CODES },
  emittedKeys: { declared: declaredEvents(), sites: emitSites().sites, unreadable: emitSites().unreadable, known: KNOWN_UNDECLARED_EMITTED_KEYS },
});

const errors = findings.filter((f) => f.severity === 'error');
const warnings = findings.filter((f) => f.severity === 'warning');
const byCheck = new Map<string, Finding[]>();
for (const f of findings) byCheck.set(`${f.severity} ${f.check}`, [...(byCheck.get(`${f.severity} ${f.check}`) ?? []), f]);
for (const [key, list] of [...byCheck.entries()].sort()) {
  process.stdout.write(`\n## ${key} (${list.length})\n`);
  for (const f of list) process.stdout.write(`- [${f.module}] ${f.message}\n`);
}
process.stdout.write(`\n${errors.length} error(s), ${warnings.length} warning(s) across ${manifests.length} manifests\n`);
const jsonAt = process.argv.indexOf('--json');
if (jsonAt >= 0 && process.argv[jsonAt + 1]) writeFileSync(process.argv[jsonAt + 1] ?? '', `${JSON.stringify(findings, null, 2)}\n`);
process.exitCode = errors.length > 0 ? 1 : 0;
