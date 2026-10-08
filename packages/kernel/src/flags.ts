/**
 * Feature flags (ADR-0029, 26 §4.8, 33 §12): declared in each module's `flags.ts`, stored only in
 * `platform.feature_flags`, evaluated server-side. The kernel holds the declaration shape and the
 * client interface; evaluation belongs to Platform.
 */
import { schemaOf, type SchemaName } from './schemas';

export const FLAG_KINDS = ['release', 'kill_switch', 'experiment', 'ops'] as const;
export type FlagKind = (typeof FLAG_KINDS)[number];

export const FLAG_KEY_PATTERN = /^[a-z_]+\.[a-z_]+$/;

export interface FlagDeclaration {
  readonly kind: FlagKind;
  readonly owner: SchemaName;
  readonly default: boolean | string;
  readonly description: string;
  /** Required for `release` flags: ≤ 90 days after reaching 100% (33 §12.1). */
  readonly removeBy?: string;
  /** Required for `kill_switch` flags: the state that stops the feature (33 §12.1). */
  readonly safeState?: boolean;
  readonly pages?: readonly string[];
}

/** No experiments on pay, rates, notices, Standing or appeals (33 §12.1 rule 2). */
const NO_EXPERIMENT_OWNERS: ReadonlySet<SchemaName> = new Set(['pay', 'standing']);

export function defineFlags<const T extends Record<string, FlagDeclaration>>(flags: T): T {
  for (const [key, flag] of Object.entries(flags)) {
    if (!FLAG_KEY_PATTERN.test(key)) throw new Error(`Flag key ${key} is not <schema>.<feature_snake> (00 §6)`);
    if (schemaOf(key) !== flag.owner) throw new Error(`Flag ${key} must be owned by the schema in its key`);
    if (flag.kind === 'release' && flag.removeBy === undefined) throw new Error(`Release flag ${key} needs removeBy (33 §12.1)`);
    if (flag.kind === 'kill_switch' && flag.safeState === undefined) throw new Error(`Kill switch ${key} needs safeState (33 §12.1)`);
    if (flag.kind === 'experiment' && NO_EXPERIMENT_OWNERS.has(flag.owner)) {
      throw new Error(`No experiments on ${flag.owner} (33 §12.1 rule 2): ${key}`);
    }
  }
  return flags;
}

/** Server-side evaluation; client components receive booleans or variants as props, never rules. */
export interface FlagsClient {
  evaluate<K extends string>(keys: readonly K[]): Promise<Readonly<Record<K, boolean | string>>>;
}
