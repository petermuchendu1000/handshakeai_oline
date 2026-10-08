/**
 * The database handle seen by module code. @pantheons/db implements it on postgres.js; the kernel
 * only fixes the shape so commands and queries stay free of driver types (33 §2.3).
 */
import type { ActorContext, BaseDbRole } from './actor';
import type { SchemaName } from './schemas';

/** Roles `app_server` may assume with `set local role` (00 §5.2, ADR-0016). */
export type DbRole = BaseDbRole | `writer_${SchemaName}` | 'app_retention';

export interface DbTransaction {
  readonly role: DbRole;
  readonly actor: ActorContext;
  /**
   * Switches to `writer_<schema>` for the callback, after domain authorisation, and back afterwards
   * (00 §5.2). Only the owning module's schema is allowed from a command context.
   */
  asWriter<T>(schema: SchemaName, fn: (writer: DbTransaction) => Promise<T>): Promise<T>;
}
