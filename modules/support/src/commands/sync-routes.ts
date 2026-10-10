/**
 * support.SyncContactRoutes (24 §3.6, §7; two-phase release sync, 35 R-143): mirror the code catalogue into
 * support.contact_routes. The preflight check that each active route's clock definition exists is a deploy check;
 * this is the apply step. System-only.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { CONTACT_ROUTES, ROUTES_CATALOGUE_VERSION } from '../domain/routes';
import { upsertRoutes } from '../infra/tickets-repo';
import { isSupportSystem } from './authorize';

export const SYNC_ROUTES_JOB = 'support.sync_contact_routes';

export const SyncContactRoutes = defineCommand({
  name: 'support.SyncContactRoutes',
  input: z.object({}),
  output: z.object({ upserted: z.number().int(), retired: z.number().int() }),
  consequential: false,
  authorize: (actor) => isSupportSystem(actor),
  handler: async (ctx) => ctx.asWriter('support', async (w) => ok(await upsertRoutes(w, CONTACT_ROUTES, ROUTES_CATALOGUE_VERSION))),
});
