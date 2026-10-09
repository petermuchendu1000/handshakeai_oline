/** Ports staffing's flows use (37 §8): implemented in infra/ or the composition root, faked in tests. */
export interface KeyedHasher {
  /** HMAC-SHA-256 hex of `purpose:value` with the server pepper; equal inputs give equal outputs. */
  hash(purpose: string, value: string): Promise<string>;
}

export interface WaitlistTokens {
  confirmToken(subscriptionId: string): Promise<string>;
  unsubscribeToken(subscriptionId: string): Promise<string>;
  /** The subscription a token names, when its MAC verifies; null otherwise. */
  verify(token: string, purpose: 'confirm' | 'unsubscribe'): Promise<string | null>;
}

export type BotCheckOutcome = 'passed' | 'failed' | 'unavailable';
export interface BotCheckPort {
  verify(token: string | null, remoteIp: string | null): Promise<BotCheckOutcome>;
}

export interface RandomBytes {
  bytes(n: number): Uint8Array;
}
