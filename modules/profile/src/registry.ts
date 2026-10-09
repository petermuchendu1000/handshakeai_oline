/**
 * Profile's registrations without the `server-only` guard, so tests can load them. Production code imports
 * `@pantheons/profile` (index.ts), which re-exports this file behind the guard.
 */
import type { AnyCommandDefinition, QueryDefinition } from '@pantheons/kernel';
import * as backgroundChecks from './commands/background-checks';
import * as credentials from './commands/credentials';
import * as cv from './commands/cv';
import * as evidence from './commands/evidence';
import * as identity from './commands/identity';
import * as pii from './commands/pii-and-pool';
import * as practitioner from './commands/practitioner';
import * as sections from './commands/sections';
import * as taxonomy from './commands/taxonomy';
import * as desk from './commands/verification-desk';
import * as workAvailability from './commands/work-and-availability';
import * as deskQueries from './queries/desk-and-system-queries';
import { internalQueries } from './queries/internal';
import * as practitionerQueries from './queries/practitioner-queries';

const isCommand = (v: unknown): v is AnyCommandDefinition => typeof v === 'object' && v !== null && (v as { kind?: unknown }).kind === 'command';
const isQuery = (v: unknown): v is QueryDefinition => typeof v === 'object' && v !== null && 'descriptor' in v && 'handler' in v;

export const commands: readonly AnyCommandDefinition[] = [practitioner, cv, sections, credentials, evidence, desk, identity, workAvailability, backgroundChecks, taxonomy, pii]
  .flatMap((m) => Object.values(m))
  .filter(isCommand);

export const queries: readonly QueryDefinition[] = [...Object.values(practitionerQueries).filter(isQuery), ...Object.values(deskQueries).filter(isQuery), ...internalQueries] as unknown as readonly QueryDefinition[];

export { subscribers } from './subscribers';
export { jobs, providerJobs } from './jobs';

export * from './commands/background-checks';
export * from './commands/credentials';
export * from './commands/cv';
export * from './commands/evidence';
export * from './commands/identity';
export * from './commands/pii-and-pool';
export * from './commands/practitioner';
export * from './commands/sections';
export * from './commands/taxonomy';
export * from './commands/verification-desk';
export * from './commands/work-and-availability';
export * from './queries/internal';
