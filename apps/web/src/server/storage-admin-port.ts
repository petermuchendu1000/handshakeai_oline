/**
 * The StorageAdminPort instance (ADR-0016, 35 R-072): with `auth-admin-port.ts`, the only place in the web app the
 * storage admin key name may appear (`pantheons/admin-client-fence`). Fails closed (null) when the key is absent.
 * [decided in build: module 11 is the first user (CV and evidence uploads); 26's own StorageAdminPort can replace the
 * adapter behind this factory without changing callers.]
 */
import 'server-only';
import { SupabaseStorageAdminPort, type FileStore } from '@pantheons/profile';
import { getServerEnv } from './env';

export function storageAdminPort(): FileStore | null {
  const url = getServerEnv().SUPABASE_URL;
  const key = process.env.SUPABASE_STORAGE_ADMIN_KEY;
  return url && key ? new SupabaseStorageAdminPort(url, key) : null;
}
