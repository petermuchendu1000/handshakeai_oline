/**
 * The database handle of this isolate (ADR-0016). Local and CI: `DATABASE_URL`. Deployed Workers: the Hyperdrive
 * binding for login role `app_server` (not declared in wrangler.jsonc yet; reported). Every query runs inside
 * `withActor`/`transaction` from @pantheons/db, never on this handle directly.
 */
import 'server-only';
import { createDb, type Db } from '@pantheons/db';
import { getServerEnv } from './env';

let db: Db | undefined;

export function getDb(): Db {
  if (db) return db;
  const url = getServerEnv().DATABASE_URL;
  if (!url) throw new Error('CONFIG_INVALID: DATABASE_URL is not set');
  db = createDb({ connection: url, applicationName: 'pantheons-web' });
  return db;
}
