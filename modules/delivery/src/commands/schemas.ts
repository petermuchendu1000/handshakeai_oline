/**
 * Export schema lifecycle (21 §3.5, §5.1). Publishing runs the PII lint (C15, X10, D-07) and needs two approvers
 * (delivery_lead + security_admin); deprecation sets a sunset date at least `delivery.schema_deprecation_min_days`
 * out. A schema that would carry a forbidden field cannot be published (DELIVERY.SCHEMA_PII_FIELD).
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { lintSchema, piiLintPasses } from '../domain/pii-lint';
import { isStaff, staffCan } from '../infra/access';
import { deprecateSchema, insertSchema, publishSchema, schemaById, schemaByVersion } from '../infra/repo';
import { guarded } from '../infra/sql';
import { addDaysInstant, dfail, param } from './common';

export const PublishExportSchema = defineCommand({
  name: 'delivery.PublishExportSchema',
  input: z.object({
    version: z.string().regex(/^[0-9]+\.[0-9]+\.[0-9]+$/),
    rowSchemas: z.record(z.string(), z.unknown()),
    datasheetSchemaVersion: z.number().int().min(1),
    datasheetFieldDefinitions: z.record(z.string(), z.unknown()),
    changelogMd: z.string().trim().max(20000).default(''),
    isBreaking: z.boolean().default(false),
    secondApproverUserId: z.uuid(),
  }),
  output: z.object({ schemaId: z.uuid(), status: z.enum(['draft', 'published']), piiFindings: z.array(z.object({ where: z.string(), field: z.string(), reason: z.string() })) }),
  consequential: false,
  errors: ['DELIVERY.SCHEMA_PII_FIELD', 'DELIVERY.SAME_PERSON'],
  authorize: isStaff,
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      if (!(await staffCan(ctx.tx, 'deliveries:write'))) return dfail('notFound');
      if (input.secondApproverUserId === ctx.actor.userId) return dfail('samePerson');
      const findings = lintSchema(input.rowSchemas, input.datasheetFieldDefinitions);
      const passes = piiLintPasses(input.rowSchemas, input.datasheetFieldDefinitions);
      return guarded<{ schemaId: string; status: 'draft' | 'published'; piiFindings: { where: string; field: string; reason: string }[] }>(w, async (sql) => {
        const existing = await schemaByVersion(w, input.version);
        const id = existing?.id ?? (await insertSchema(sql, { version: input.version, rowSchemas: input.rowSchemas, datasheetSchemaVersion: input.datasheetSchemaVersion, datasheetFieldDefinitions: input.datasheetFieldDefinitions, changelogMd: input.changelogMd, isBreaking: input.isBreaking, piiLintPassed: passes }));
        if (!passes) {
          await ctx.recordAudit({ action: 'config_change', objectType: 'export_schema', objectId: id, clientVisibility: 'none', details: { pii_findings: findings.length } });
          return ok({ schemaId: id, status: 'draft' as const, piiFindings: findings });
        }
        if (!(await publishSchema(sql, id, ctx.actor.userId as string, input.secondApproverUserId))) return dfail('invalidTransition');
        await ctx.recordAudit({ action: 'publish', objectType: 'export_schema', objectId: id, clientVisibility: 'none', details: { version: input.version } });
        return ok({ schemaId: id, status: 'published' as const, piiFindings: [] });
      });
    }),
});

export const DeprecateExportSchema = defineCommand({
  name: 'delivery.DeprecateExportSchema',
  input: z.object({ schemaId: z.uuid(), sunsetOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }),
  output: z.object({ schemaId: z.uuid(), sunsetOn: z.string() }),
  consequential: false,
  authorize: isStaff,
  handler: async (ctx, input) =>
    ctx.asWriter('delivery', async (w) => {
      if (!(await staffCan(ctx.tx, 'deliveries:write'))) return dfail('notFound');
      const schema = await schemaById(w, input.schemaId);
      if (!schema) return dfail('notFound');
      const minDays = await param(ctx, 'delivery.schema_deprecation_min_days');
      if (!minDays.ok) return minDays;
      const floor = addDaysInstant(ctx.now, minDays.value).slice(0, 10);
      const sunset = input.sunsetOn && input.sunsetOn >= floor ? input.sunsetOn : floor;
      return guarded(w, async (sql) => {
        if (!(await deprecateSchema(sql, schema.id, sunset))) return dfail('invalidTransition');
        await ctx.recordAudit({ action: 'config_change', objectType: 'export_schema', objectId: schema.id, clientVisibility: 'none', details: { deprecated: true, sunset_on: sunset } });
        return ok({ schemaId: schema.id, sunsetOn: sunset });
      });
    }),
});
