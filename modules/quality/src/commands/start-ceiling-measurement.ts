/**
 * quality.StartCeilingMeasurement (16 §5.1, §4.9.1; A-11; system job `quality.schedule_ceiling` or QA lead): a
 * stratified sample of `quality.ceiling_items` items (smallest `ceiling|item_id` draws per brief type), rated blind by
 * `quality.ceiling_raters_per_item` field-qualified experts; needs ≥ 5 eligible raters. Emits
 * `quality.ceiling_sample.requested` (15 issues the paid ceiling briefs at the Referee rate, C1).
 */
import { defineCommand, isSystem, ok } from '@pantheons/kernel';
import { QualityCeilingSampleRequested } from '@pantheons/contracts/quality';
import { z } from 'zod';
import { drawHex } from '../domain/sampling';
import { isQaLead, staffCan } from '../infra/access';
import { activeQualificationsInFields } from '../infra/referees';
import { q } from '../infra/sql';
import { qualityPorts } from '../runtime';
import { params, qfail, tid } from './common';

export const StartCeilingMeasurement = defineCommand({
  name: 'quality.StartCeilingMeasurement',
  input: z.object({ projectId: z.uuid(), labOrgId: z.uuid(), fieldId: z.uuid(), standardVersionId: z.uuid() }),
  output: z.object({ requestId: z.uuid(), itemIds: z.array(z.uuid()), ratersPerItem: z.number().int() }),
  consequential: false,
  errors: ['QUALITY.INSUFFICIENT_CEILING_RATERS'],
  authorize: (a) => isSystem(a) || isQaLead(a),
  handler: async (ctx, input) => {
    if (!isSystem(ctx.actor) && !(await staffCan(ctx.tx, 'quality:read', input.labOrgId, input.fieldId))) return qfail('notFound');
    return ctx.asWriter('quality', async (w) => {
      const p = await params(ctx, ['quality.ceiling_items', 'quality.ceiling_raters_per_item'] as const);
      if (!p.ok) return p;
      const raters = await activeQualificationsInFields(w, [input.fieldId]);
      if (new Set(raters.map((r) => r.practitionerId)).size < 5) return qfail('insufficientCeilingRaters', { eligible: raters.length });
      const keys = qualityPorts().samplingKeys;
      const version = keys.currentVersion();
      if (version === null) return qfail('samplingKeyMissing');
      const items = await q(w)<{ item_id: string; brief_type: string }[]>`
        select distinct a.item_id, a.brief_type from quality.submission_assessments a join quality.review_policies p on p.id = a.review_policy_id
         where p.project_id = ${input.projectId} and a.standard_version_id = ${input.standardVersionId} and a.purpose in ('production','pilot')`;
      const byType = new Map<string, { itemId: string; draw: string }[]>();
      for (const i of items) byType.set(i.brief_type, [...(byType.get(i.brief_type) ?? []), { itemId: i.item_id, draw: drawHex(keys, version, 'ceiling', i.item_id) as string }]);
      const total = items.length;
      const want = Math.min(p.value['quality.ceiling_items'], total);
      const picked: string[] = [];
      for (const [, list] of [...byType.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
        const share = Math.round((list.length / Math.max(1, total)) * want);
        picked.push(...list.sort((a, b) => (a.draw < b.draw ? -1 : 1)).slice(0, share).map((x) => x.itemId));
      }
      const requestId = crypto.randomUUID();
      const e = await ctx.emit(QualityCeilingSampleRequested, { run_id: requestId, project_id: tid('prj', input.projectId), standard_version_id: tid('std', input.standardVersionId), item_ids: picked.map((id) => tid('itm', id)), raters_per_item: p.value['quality.ceiling_raters_per_item'], field_id: tid('fld', input.fieldId) }, { aggregateId: requestId, tenantId: input.labOrgId });
      if (!e.ok) return e;
      return ok({ requestId, itemIds: picked, ratersPerItem: p.value['quality.ceiling_raters_per_item'] });
    });
  },
});
