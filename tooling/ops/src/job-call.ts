/**
 * Calls one `/api/jobs/<job>` endpoint with a freshly minted job token (33 §3.3 `pnpm ops:job`,
 * §5.3, §10.2, §10.3; RB-01 uses the same tool against production).
 *
 *   node tooling/ops/src/job-call.ts --job platform.deploy_guard --issuer ci \
 *     --secret-env CI_JOB_TOKEN_SECRET [--base-url https://app.pantheonsai.com] [--method GET] \
 *     [--body-file body.json] [--out response.json] [--run-id <id>] [--query key=value ...]
 *
 * The secret is read from the environment variable named by --secret-env and never printed.
 * When CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET are set, the Cloudflare Access service-token
 * headers are added (staging is behind Access).
 * The base URL defaults to $JOBS_BASE_URL. Exit code 0 on HTTP 2xx, 1 otherwise; the response body
 * goes to --out (or stdout), the status line to stderr.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { isJobName, mintJobToken, type JobTokenIssuer } from './job-token.ts';

const ISSUERS: readonly JobTokenIssuer[] = ['jobs', 'ci', 'backup'];

function fail(message: string): never {
  process.stderr.write(`job-call: ${message}\n`);
  process.exit(2);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      job: { type: 'string' },
      issuer: { type: 'string', default: 'ci' },
      'secret-env': { type: 'string', default: 'CI_JOB_TOKEN_SECRET' },
      'base-url': { type: 'string' },
      method: { type: 'string', default: 'POST' },
      'body-file': { type: 'string' },
      out: { type: 'string' },
      'run-id': { type: 'string' },
      query: { type: 'string', multiple: true },
      'timeout-seconds': { type: 'string', default: '60' },
    },
    strict: true,
  });

  const job = values.job ?? fail('--job is required');
  if (!isJobName(job)) fail(`invalid job name ${job}`);
  const issuer = values.issuer as JobTokenIssuer;
  if (!ISSUERS.includes(issuer)) fail(`--issuer must be one of ${ISSUERS.join(', ')}`);
  const secretEnv = values['secret-env'];
  const secret = process.env[secretEnv];
  if (secret === undefined || secret === '') fail(`environment variable ${secretEnv} is not set`);
  const baseUrl = values['base-url'] ?? process.env['JOBS_BASE_URL'] ?? fail('--base-url or JOBS_BASE_URL is required');
  const method = values.method.toUpperCase();
  if (method !== 'GET' && method !== 'POST') fail('--method must be GET or POST');
  const runId = values['run-id'] ?? process.env['GITHUB_RUN_ID'] ?? randomUUID();

  const url = new URL(`/api/jobs/${job}`, baseUrl);
  for (const pair of values.query ?? []) {
    const eq = pair.indexOf('=');
    if (eq <= 0) fail(`--query expects key=value, got ${pair}`);
    url.searchParams.append(pair.slice(0, eq), pair.slice(eq + 1));
  }

  const token = await mintJobToken({ job, runId: String(runId), issuer, secret });
  const headers: Record<string, string> = {
    authorization: `Bearer ${token}`,
    'x-run-id': String(runId),
    'user-agent': 'pantheons-ops/job-call',
  };
  // Staging and previews sit behind Cloudflare Access (33 §4.1); CI passes an Access service token.
  const accessId = process.env['CF_ACCESS_CLIENT_ID'];
  const accessSecret = process.env['CF_ACCESS_CLIENT_SECRET'];
  if (accessId !== undefined && accessId !== '' && accessSecret !== undefined && accessSecret !== '') {
    headers['cf-access-client-id'] = accessId;
    headers['cf-access-client-secret'] = accessSecret;
  }
  let body: string | undefined;
  if (values['body-file'] !== undefined) {
    if (method === 'GET') fail('--body-file cannot be used with GET');
    body = await readFile(values['body-file'], 'utf8');
    JSON.parse(body);
    headers['content-type'] = 'application/json';
  }

  const timeoutMs = Number.parseInt(values['timeout-seconds'], 10) * 1000;
  const response = await fetch(url, {
    method,
    headers,
    ...(body === undefined ? {} : { body }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  process.stderr.write(`job-call: ${method} ${url.pathname} -> ${response.status}\n`);
  if (values.out !== undefined) await writeFile(values.out, text);
  else process.stdout.write(text.endsWith('\n') ? text : `${text}\n`);
  process.exit(response.ok ? 0 : 1);
}

main().catch((error: unknown) => {
  fail(error instanceof Error ? error.message : String(error));
});
