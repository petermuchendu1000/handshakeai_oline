import { createRuntime } from './composition';
import * as comms from '@pantheons/comms';

const rt = createRuntime({ seed: 'scratch', startAt: new Date().toISOString() });
const actor = rt.systemActor('comms.sync_catalogue', crypto.randomUUID());
const def = rt.lookup('comms.SyncCatalogue');
const r = await rt.command(def as never, actor, { apply: true } as never);
console.log('SyncCatalogue →', JSON.stringify(r, null, 1).slice(0, 1200));
const counts = await rt.sql<{ templates: number; versions: number; inreview: number; published: number; drafts: number }>(
  `select (select count(*) from comms.templates)::int as templates,
          (select count(*) from comms.template_versions)::int as versions,
          (select count(*) from comms.template_versions where status = 'in_review')::int as inreview,
          (select count(*) from comms.template_versions where status = 'published')::int as published,
          (select count(*) from comms.template_versions where status = 'draft')::int as drafts`);
console.log('counts', JSON.stringify(counts[0]));
const self = await rt.sql<{ n: number }>(`select count(*)::int as n from comms.template_versions where published_by is not null`);
console.log('versions with published_by set (must be 0):', self[0]?.n);
await rt.close();
void comms;
