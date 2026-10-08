/**
 * Typed external IDs (00 §3.2): `<prefix>_<26-char Crockford base32 of the 128-bit UUID>`,
 * lossless, so there is no extra column. Prefixes are unique across the system and come only from
 * the generated registry.
 */
import { z } from 'zod';
import { CROCKFORD_CLASS, decodeBigInt, encodeBigInt } from './crockford';
import { PREFIX_REGISTRY } from './prefixes.generated';
import { bigIntToUuid, isUuid, uuidToBigInt, type Uuid } from './uuid';
import type { SchemaName } from '../schemas';

type Registry = typeof PREFIX_REGISTRY;
export type TypedIdPrefix = { [S in keyof Registry]: keyof Registry[S] }[keyof Registry] & string;
export type PrefixOf<S extends SchemaName> = keyof Registry[S] & string;

declare const typedIdBrand: unique symbol;
export type TypedId<P extends TypedIdPrefix = TypedIdPrefix> = `${P}_${string}` & { readonly [typedIdBrand]: P };

export interface PrefixInfo {
  readonly prefix: TypedIdPrefix;
  readonly owner: SchemaName;
  readonly label: string;
}

/** Flat registry (prefix → owner and label), built once from the generated table. */
export const PREFIXES: ReadonlyMap<string, PrefixInfo> = (() => {
  const map = new Map<string, PrefixInfo>();
  for (const [owner, entries] of Object.entries(PREFIX_REGISTRY) as [SchemaName, Record<string, string>][]) {
    for (const [prefix, label] of Object.entries(entries)) {
      if (map.has(prefix)) throw new Error(`Typed-ID prefix ${prefix} registered twice (00 §3.2)`);
      map.set(prefix, { prefix: prefix as TypedIdPrefix, owner, label });
    }
  }
  return map;
})();

export function isRegisteredPrefix(value: string): value is TypedIdPrefix {
  return PREFIXES.has(value);
}

export const TYPED_ID_BODY_LENGTH = 26;
const BODY = new RegExp(`^${CROCKFORD_CLASS}{26}$`);

export function formatTypedId<P extends TypedIdPrefix>(prefix: P, uuid: string): TypedId<P> {
  if (!isRegisteredPrefix(prefix)) throw new TypeError(`Unregistered typed-ID prefix ${String(prefix)}`);
  return `${prefix}_${encodeBigInt(uuidToBigInt(uuid), TYPED_ID_BODY_LENGTH)}` as TypedId<P>;
}

export interface ParsedTypedId<P extends TypedIdPrefix = TypedIdPrefix> {
  readonly prefix: P;
  readonly uuid: Uuid;
  readonly canonical: TypedId<P>;
}

/**
 * Parses a typed ID. Input is case-insensitive (00 §3.3); the result carries the canonical
 * spelling (lower-case prefix, upper-case body). Returns null for anything malformed or unregistered.
 */
export function parseTypedId<P extends TypedIdPrefix>(text: string, expected?: P): ParsedTypedId<P> | null {
  const sep = text.indexOf('_');
  if (sep < 3 || sep > 4) return null;
  const prefix = text.slice(0, sep).toLowerCase();
  const body = text.slice(sep + 1).toUpperCase();
  if (!isRegisteredPrefix(prefix)) return null;
  if (expected !== undefined && prefix !== expected) return null;
  if (!BODY.test(body)) return null;
  const n = decodeBigInt(body);
  if (n === null || n >= 1n << 128n) return null;
  const uuid = bigIntToUuid(n);
  return { prefix: prefix as P, uuid, canonical: `${prefix}_${body}` as TypedId<P> };
}

export function typedIdToUuid(id: string): Uuid {
  const parsed = parseTypedId(id);
  if (!parsed) throw new TypeError(`Not a typed ID: ${id}`);
  return parsed.uuid;
}

/** Accepts a UUID or a typed ID and returns the UUID (database form). */
export function toUuid(value: string): Uuid {
  if (isUuid(value)) return value.toLowerCase() as Uuid;
  return typedIdToUuid(value);
}

function canonicalPattern(prefixes: readonly string[]): RegExp {
  return new RegExp(`^(?:${prefixes.join('|')})_${CROCKFORD_CLASS}{26}$`);
}

/**
 * zod schema for a canonical typed ID with one prefix, e.g. `typedId('run')` (00 §10).
 * A plain string schema at runtime, so it converts to JSON Schema for the contract snapshots.
 */
export function typedId<P extends TypedIdPrefix>(prefix: P): z.ZodType<TypedId<P>, string> {
  if (!isRegisteredPrefix(prefix)) throw new TypeError(`Unregistered typed-ID prefix ${String(prefix)}`);
  return z.string().regex(canonicalPattern([prefix]), `Expected a ${prefix}_ typed ID`) as unknown as z.ZodType<TypedId<P>, string>;
}

/** zod schema for a canonical typed ID with any registered prefix (event payloads whose prefix the documents do not name). */
export const anyTypedId: z.ZodType<TypedId, string> = z
  .string()
  .regex(canonicalPattern([...PREFIXES.keys()]), 'Expected a typed ID with a registered prefix') as unknown as z.ZodType<TypedId, string>;
