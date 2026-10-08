import { buildManifests } from './generate/manifests.js';
import { readEventRegistry } from './generate/registry.js';
const ms = buildManifests(readEventRegistry());
for (const m of ms) process.stdout.write(`${m.schema.padEnd(9)} cmd=${m.commands.length} conseq=${m.commands.filter((c) => c.consequential).length} nofam=${m.commands.filter((c) => c.consequential && !c.reasonFamily).length} calls=${m.commands.reduce((a, c) => a + c.calls.length, 0)} q=${m.queries.length} pub=${m.publishes.length} con=${m.consumes.length} jobs=${m.jobs.length} flags=${m.flags.map((f) => f.key).join(',')} own=${m.parameters.owns.length} reads=${m.parameters.reads.length} perms=${m.permissions.length} pages=${m.pages.primary.length}/${m.pages.contributes.length}\n`);
const p = ms.find((m) => m.schema === process.argv[2]);
if (p) process.stdout.write(JSON.stringify({ owns: p.parameters.owns, reads: p.parameters.reads, fams: [...new Set(p.commands.map((c) => c.reasonFamily))], calls: p.commands.filter((c) => c.calls.length).map((c) => `${c.name}->${c.calls.join(',')}`), jobs: p.jobs.map((j) => j.name) }, null, 1) + '\n');
