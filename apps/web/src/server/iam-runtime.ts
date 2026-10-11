/**
 * IAM's runtime (flows/runtime.ts) assembled from configuration. Each port fails closed when its configuration is
 * missing: no pepper or Supabase URL means sign-in is unavailable (S-01 dependency state), never insecure.
 */
import 'server-only';
import { ResendEmailPort, systemClock } from '@pantheons/adapters';
import { HmacKeyedHasher, JwksTokenVerifier, SupabaseAuthPort, type BotCheckPort, type DataExportWorkflowRuntime, type IamRuntime, type RegisteredExporter } from '@pantheons/iam';
import { ok, systemActor, webCryptoRandom, type EmailPort, type Result } from '@pantheons/kernel';
import * as commsContracts from '@pantheons/contracts/comms';
import * as contentContracts from '@pantheons/contracts/content';
import * as iamContracts from '@pantheons/contracts/iam';
import * as labsContracts from '@pantheons/contracts/labs';
import * as opsContracts from '@pantheons/contracts/ops';
import * as payContracts from '@pantheons/contracts/pay';
import * as profileContracts from '@pantheons/contracts/profile';
import * as qualityContracts from '@pantheons/contracts/quality';
import * as recordContracts from '@pantheons/contracts/record';
import * as staffingContracts from '@pantheons/contracts/staffing';
import * as standingContracts from '@pantheons/contracts/standing';
import * as supportContracts from '@pantheons/contracts/support';
import * as vettingContracts from '@pantheons/contracts/vetting';
import * as workContracts from '@pantheons/contracts/work';
import { authAdminPort } from './auth-admin-port';
import { runCommand, runQuery } from './composition';
import { getServerEnv } from './env';
import { MailpitEmailPort } from './mailpit-email';

export class IdentityNotConfiguredError extends Error {
  override readonly name = 'IdentityNotConfiguredError';
  constructor(readonly variables: readonly string[]) {
    super(`CONFIG_INVALID: ${variables.join(', ')}`);
  }
}

/**
 * Turnstile (10 §8 BotCheckPort). The S-01 widget needs a site key and a CSP change for challenges.cloudflare.com
 * (middleware, not this package); until both exist the check reports `unavailable` and the normal throttles apply.
 */
function botCheck(secret: string | undefined): BotCheckPort {
  if (!secret) return { verify: async () => 'unavailable' };
  return {
    async verify(token, remoteIp) {
      if (!token) return 'failed';
      try {
        const body = new URLSearchParams({ secret, response: token, ...(remoteIp ? { remoteip: remoteIp } : {}) });
        const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
        if (!response.ok) return 'unavailable';
        return ((await response.json()) as { success?: boolean }).success ? 'passed' : 'failed';
      } catch {
        return 'unavailable';
      }
    },
  };
}

function emailPort(): EmailPort {
  const env = getServerEnv();
  if (env.ENVIRONMENT === 'local' && env.MAILPIT_URL) return new MailpitEmailPort(env.MAILPIT_URL);
  if (env.RESEND_API_KEY) return new ResendEmailPort(env.RESEND_API_KEY);
  return { send: async () => Promise.reject(new Error('No email provider configured')) };
}

let runtime: IamRuntime | undefined;

export function iamRuntime(): IamRuntime {
  if (runtime) return runtime;
  const env = getServerEnv();
  const missing = (['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'IAM_HASH_PEPPER', 'DATABASE_URL'] as const).filter((k) => !env[k]);
  if (missing.length > 0) throw new IdentityNotConfiguredError(missing);
  const supabaseUrl = env.SUPABASE_URL as string;
  runtime = {
    clock: systemClock,
    random: webCryptoRandom,
    hasher: new HmacKeyedHasher(env.IAM_HASH_PEPPER as string),
    auth: new SupabaseAuthPort(supabaseUrl, env.SUPABASE_PUBLISHABLE_KEY as string),
    authAdmin: authAdminPort(),
    tokens: new JwksTokenVerifier(supabaseUrl, () => Date.now()),
    botCheck: botCheck(env.TURNSTILE_SECRET_KEY),
    email: emailPort(),
    emailFrom: env.AUTH_EMAIL_FROM ?? 'no-reply@mail.pantheonsai.com',
    command: runCommand,
    query: runQuery,
  };
  return runtime;
}

/**
 * The E-49 export registry, bound here because the composition root is the only place modules meet (37 §9) and
 * a flow may not import another module's descriptor (00 §4). Order does not matter: the workflow walks
 * `EXPORTER_MODULES` and asks for each by name, so a module missing from this map fails the run with its own
 * name rather than quietly leaving a part out of someone's archive (10 §4.8 item 1).
 *
 * **26 is absent, and that is the current honest state:** `platform.ExportPractitionerData` does not exist yet,
 * so every run reports `exporter_not_registered:platform` and no export reaches `ready`. That is the designed
 * failure — the 48-hour promise is about the whole archive, and 26 holds the audit and consent rows (10 §4.8
 * item 1). Reported to 26.
 */
const EXPORT_DESCRIPTORS = {
  iam: iamContracts.ExportPractitionerData,
  profile: profileContracts.ExportPractitionerData,
  vetting: vettingContracts.ExportPractitionerData,
  labs: labsContracts.ExportPractitionerData,
  staffing: staffingContracts.ExportPractitionerData,
  work: workContracts.ExportPractitionerData,
  quality: qualityContracts.ExportPractitionerData,
  pay: payContracts.ExportPractitionerData,
  standing: standingContracts.ExportPractitionerData,
  record: recordContracts.ExportPractitionerData,
  comms: commsContracts.ExportPractitionerData,
  content: contentContracts.ExportPractitionerData,
  support: supportContracts.ExportPractitionerData,
  ops: opsContracts.ExportPractitionerData,
} as const;

function exporters(): RegisteredExporter[] {
  return Object.entries(EXPORT_DESCRIPTORS).map(([module, descriptor]) => ({
    module: module as RegisteredExporter['module'],
    async run(practitionerId: string, correlationId: string): Promise<Result<{ parts: unknown; fileIds?: readonly string[] }>> {
      const answer = await runQuery(descriptor as never, systemActor('iam.data_export', correlationId), { practitionerId } as never);
      if (!answer.ok) return answer;
      // The parts differ in shape between modules (some wrap them, some do not); the archive needs the parts
      // and the file ids, and takes neither on trust.
      const value = answer.value as { parts?: unknown; fileIds?: readonly string[] };
      return ok({ parts: value.parts ?? value, ...(value.fileIds === undefined ? {} : { fileIds: value.fileIds }) });
    },
  }));
}

/**
 * The runtime `iam.data_export` runs with. `archiveStore` is deliberately **absent**: putting the archive in the
 * bucket needs `StorageAdminPort`, the only holder of the Storage admin key (ADR-0016), and it is not wired in
 * this build. The workflow therefore fails with `archive_store_unavailable` and E-49 shows that honestly —
 * reporting `ready` for an archive nobody wrote would hand a person a dead link and tell them their data was
 * waiting, which is the one failure C15 cannot tolerate.
 */
export function dataExportRuntime(): DataExportWorkflowRuntime {
  return { ...iamRuntime(), exporters: exporters() };
}
