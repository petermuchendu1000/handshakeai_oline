/**
 * Delivery's registrations without the `server-only` guard, so tests can load them. Production imports
 * `@pantheons/delivery` (index.ts), which re-exports this behind the guard. The composition root reads `commands`,
 * `queries`, `subscribers`, `jobs` from here (21 §5).
 */
import type { AnyCommandDefinition, QueryDefinition } from '@pantheons/kernel';
import * as acceptance from './commands/acceptance';
import * as datasheet from './commands/datasheet';
import * as deliver from './commands/deliver';
import * as destinations from './commands/destinations';
import * as eventHandlers from './commands/event-handlers';
import * as jobCommands from './commands/job-commands';
import * as prepare from './commands/prepare';
import * as retention from './commands/retention';
import * as schedule from './commands/schedule';
import * as schemas from './commands/schemas';
import * as queriesMod from './queries/queries';

const modules = [acceptance, datasheet, deliver, destinations, eventHandlers, jobCommands, prepare, retention, schedule, schemas];

const isCommand = (v: unknown): v is AnyCommandDefinition => typeof v === 'object' && v !== null && (v as { kind?: unknown }).kind === 'command';
const isQuery = (v: unknown): v is QueryDefinition => typeof v === 'object' && v !== null && 'descriptor' in v && 'handler' in v;

export const commands: readonly AnyCommandDefinition[] = modules.flatMap((m) => Object.values(m)).filter(isCommand);
export const queries: readonly QueryDefinition[] = Object.values(queriesMod).filter(isQuery) as unknown as readonly QueryDefinition[];

export { subscribers } from './subscribers';
export { jobs, type JobDeclaration } from './jobs';
export { configureDeliveryPorts, deliveryPorts, type DeliveryPorts, type AgeEncryptor } from './runtime';
