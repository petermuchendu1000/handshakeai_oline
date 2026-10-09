/**
 * The AuthAdminPort instance (ADR-0016, 35 R-072). This file and IAM's `infra/auth-admin-port.ts` are the only
 * places the admin key name may appear (`pantheons/admin-client-fence`). Fails closed when the key is absent.
 */
import 'server-only';
import { SupabaseAuthAdminPort, type AuthAdminPort } from '@pantheons/iam';
import { getServerEnv } from './env';

const UNCONFIGURED: AuthAdminPort = {
  deleteFactor: async () => ({ ok: false, failure: 'unavailable' }),
  deleteUser: async () => ({ ok: false, failure: 'unavailable' }),
};

export function authAdminPort(): AuthAdminPort {
  const url = getServerEnv().SUPABASE_URL;
  const key = process.env.SUPABASE_AUTH_ADMIN_KEY;
  return url && key ? new SupabaseAuthAdminPort(url, key) : UNCONFIGURED;
}
