/**
 * Work's registrations without the `server-only` guard, so tests can load them. Production code imports
 * `@pantheons/work` (index.ts), which re-exports this file behind the guard.
 */
import type { AnyCommandDefinition, QueryDefinition } from '@pantheons/kernel';
import * as catalogue from './commands/catalogue';
import * as drafts from './commands/drafts';
import * as issue from './commands/issue-briefs';
import * as items from './commands/items';
import * as lifecycle from './commands/lifecycle';
import * as maintenance from './commands/maintenance';
import * as openBrief from './commands/open-brief';
import * as qualificationItems from './commands/qualification-items';
import * as reserve from './commands/reserve-next-brief';
import * as sessions from './commands/sessions';
import * as skipReport from './commands/skip-and-report';
import * as submit from './commands/submit';
import * as corrections from './commands/time-corrections';
import * as upstream from './commands/upstream-handlers';
import * as workLog from './commands/work-log';
import * as ops from './queries/ops-and-integration';
import * as queue from './queries/queue-and-log';
import * as workspace from './queries/workspace';

const isCommand = (v: unknown): v is AnyCommandDefinition => typeof v === 'object' && v !== null && (v as { kind?: unknown }).kind === 'command';
const isQuery = (v: unknown): v is QueryDefinition => typeof v === 'object' && v !== null && 'descriptor' in v && 'handler' in v;

export const commands: readonly AnyCommandDefinition[] = [catalogue, drafts, issue, items, lifecycle, maintenance, openBrief, qualificationItems, reserve, sessions, skipReport, submit, corrections, upstream, workLog]
  .flatMap((m) => Object.values(m))
  .filter(isCommand);

export const queries: readonly QueryDefinition[] = [workspace, queue, ops].flatMap((m) => Object.values(m)).filter(isQuery) as unknown as readonly QueryDefinition[];

export { subscribers } from './subscribers';
export { jobs, type JobDeclaration } from './jobs';
export { flags } from './flags';

export * from './commands/catalogue';
export * from './commands/drafts';
export * from './commands/issue-briefs';
export * from './commands/items';
export * from './commands/lifecycle';
export * from './commands/maintenance';
export * from './commands/open-brief';
export * from './commands/qualification-items';
export * from './commands/reserve-next-brief';
export * from './commands/sessions';
export * from './commands/skip-and-report';
export * from './commands/submit';
export * from './commands/time-corrections';
export * from './commands/upstream-handlers';
export * from './commands/work-log';
