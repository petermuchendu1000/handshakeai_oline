/**
 * The postgres.js client (02 §3.1): the Workers connect as login role `app_server` through Hyperdrive
 * (ADR-0016). This package is the only one that imports `postgres` (33 §2.3).
 */
import postgres from 'postgres';

export type Sql = postgres.Sql;
export type TransactionSql = postgres.TransactionSql;

/** The Hyperdrive binding as the Worker sees it (only the field we read). */
export interface HyperdriveBinding {
  readonly connectionString: string;
}

export interface DbOptions {
  /** A Hyperdrive binding (production, staging) or a plain connection string (local, CI). */
  readonly connection: HyperdriveBinding | string;
  /** Pool size per isolate; Hyperdrive pools upstream, so keep it small. */
  readonly max?: number;
  readonly applicationName?: string;
}

export interface Db {
  readonly sql: Sql;
  close(): Promise<void>;
}

export function connectionString(connection: HyperdriveBinding | string): string {
  return typeof connection === 'string' ? connection : connection.connectionString;
}

export function createDb(options: DbOptions): Db {
  const sql = postgres(connectionString(options.connection), {
    max: options.max ?? 5,
    // Transaction-pooled connections (Hyperdrive, Supavisor) do not keep prepared statements.
    prepare: false,
    connection: { application_name: options.applicationName ?? 'pantheons' },
    // bigint columns (money, 00 §7.1) come back as JavaScript bigint, never as a float.
    types: { bigint: postgres.BigInt },
  });
  return { sql, close: () => sql.end({ timeout: 5 }) };
}
