/**
 * @pantheons/labs: module 13. Registration surface for the composition root ONLY
 * (apps/web/src/server/composition.ts). Other modules import @pantheons/contracts/labs, never this package.
 *
 * What the composition root wires:
 *   commands, queries   every definition, run through executeCommand / the QueryRegistry
 *   subscribers         subscribe(...) registrations for platform.deliver_event
 *   jobs                schedules and the command each job runs; providerJobs are the flows of provider-calling jobs
 *   flows               application services the Server Actions and route handlers call
 *   adapters            the provider ports implemented in infra/ (Turnstile, Cal.com, typed in-app signing, billing)
 */
import 'server-only';
export { manifest } from './manifest';
export * from './registry';

export type { LabsRuntime } from './flows/runtime';
export * from './flows/lead-flows';
export * from './flows/provider-sync';
export { CalcomCalendar, CALCOM_API_VERSION, FakeBilling, TurnstileBotCheck, TypedInAppSigning, UnavailableBilling } from './infra/adapters';
export { webCryptoSha256 } from './infra/hash';
export type { BillingPort, BotCheckPort, CalendarPort, DocumentSigningPort, Sha256Port, SowPdfRendererPort } from './domain/ports';
export { LABS_ERRORS } from './domain/errors';
export * from './domain/enums';
export { SOW_SECTIONS } from './domain/sow';
export { LISTING_SECTIONS } from './domain/engagements';
export { scopeStepSchemas, DATA_PURPOSES, HARMFUL_CONTENT_CATEGORIES } from './domain/scope';
