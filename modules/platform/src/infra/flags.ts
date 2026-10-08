/**
 * EvaluateFlags (26 §4.8 item 4, ADR-0029): rules come from `platform.get_flag_rules`, evaluation is pure
 * (domain/flags.ts) and deterministic per subject. Callers receive booleans or variants, never rules.
 */
import { sqlOf } from '@pantheons/db';
import type { ActorContext, DbTransaction, FlagsClient } from '@pantheons/kernel';
import { evaluateFlagRules } from '../domain/flags';
import { hmacSha256 } from '../domain/job-token';

async function bucketOf(flagKey: string, subject: string): Promise<number> {
  const digest = await hmacSha256(flagKey, subject);
  return (((digest[0] ?? 0) << 8) | (digest[1] ?? 0)) % 10_000;
}

export class PgFlagsClient implements FlagsClient {
  constructor(
    private readonly tx: () => DbTransaction,
    private readonly actor: ActorContext,
    private readonly environment: string,
    /** Declared defaults from the modules' flags.ts, used when a flag has no row (fail closed). */
    private readonly defaults: Readonly<Record<string, boolean | string>> = {},
  ) {}

  async evaluate<K extends string>(keys: readonly K[]): Promise<Readonly<Record<K, boolean | string>>> {
    const rows = await sqlOf(this.tx())<{ key: string; rules: unknown }[]>`select key, rules from platform.get_flag_rules(${[...keys] as string[]})`;
    const byKey = new Map(rows.map((r) => [r.key, r.rules]));
    const subjectId = this.actor.userId ?? this.actor.labOrgId ?? null;
    const out = {} as Record<K, boolean | string>;
    for (const key of keys) {
      const declared = this.defaults[key] ?? false;
      const rules = byKey.get(key);
      out[key] =
        rules === undefined
          ? declared
          : evaluateFlagRules(
              rules,
              {
                environment: this.environment,
                actorKind: this.actor.kind,
                userId: this.actor.userId,
                labOrgId: this.actor.labOrgId ?? null,
                bucket: subjectId === null ? null : await bucketOf(key, subjectId),
              },
              declared,
            );
    }
    return out;
  }
}
