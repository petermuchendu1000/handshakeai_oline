/**
 * Better Stack heartbeats (ADR-0030, H1–H3): `GET https://incidents.betterstack.com/api/v1/heartbeat/<token>`,
 * with `/fail` appended to report a failure (Better Stack docs, checked 8 Oct 2026). The status page
 * (`StatusPort`) adapter is not implemented yet: its API could not be verified from this environment.
 */
import type { HeartbeatPort } from '@pantheons/kernel';
import { ProviderError, defaultFetch, type FetchLike } from '../http';

export const BETTER_STACK_HEARTBEAT_BASE = 'https://incidents.betterstack.com/api/v1/heartbeat/';

export class BetterStackHeartbeat implements HeartbeatPort {
  /** `tokens` maps heartbeat names (`H1`, `H2`, `H3`) to their secret tokens. */
  constructor(
    private readonly tokens: Readonly<Record<string, string>>,
    private readonly fetchImpl: FetchLike = defaultFetch,
  ) {}

  async ping(heartbeat: string, outcome: 'ok' | 'fail' = 'ok'): Promise<void> {
    const token = this.tokens[heartbeat];
    if (!token) throw new Error(`No Better Stack token for heartbeat ${heartbeat}`);
    const url = `${BETTER_STACK_HEARTBEAT_BASE}${encodeURIComponent(token)}${outcome === 'fail' ? '/fail' : ''}`;
    const response = await this.fetchImpl(url, { method: 'GET' });
    if (!response.ok) throw new ProviderError('betterstack', 'heartbeat', response.status);
  }
}
