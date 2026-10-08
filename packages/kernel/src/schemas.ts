/**
 * The 17 bounded contexts, named by their Postgres schema (03 §1, 00 §6).
 */
export const SCHEMAS = [
  'iam',
  'profile',
  'vetting',
  'labs',
  'staffing',
  'work',
  'quality',
  'pay',
  'standing',
  'record',
  'ledger',
  'delivery',
  'comms',
  'content',
  'support',
  'ops',
  'platform',
] as const;

export type SchemaName = (typeof SCHEMAS)[number];

/** Module number (03 §1) for each schema. */
export const MODULE_NUMBERS: Readonly<Record<SchemaName, number>> = {
  iam: 10,
  profile: 11,
  vetting: 12,
  labs: 13,
  staffing: 14,
  work: 15,
  quality: 16,
  pay: 17,
  standing: 18,
  record: 19,
  ledger: 20,
  delivery: 21,
  comms: 22,
  content: 23,
  support: 24,
  ops: 25,
  platform: 26,
};

const SCHEMA_SET: ReadonlySet<string> = new Set(SCHEMAS);

export function isSchemaName(value: string): value is SchemaName {
  return SCHEMA_SET.has(value);
}

/** `pay` → `PAY`: the prefix of every error code a module raises (00 §11). */
export function errorPrefix(schema: SchemaName): Uppercase<SchemaName> {
  return schema.toUpperCase() as Uppercase<SchemaName>;
}

/** Splits a module-qualified name (`pay.ApprovePayRun`, `pay.pay_run.approved`) and returns its schema. */
export function schemaOf(qualifiedName: string): SchemaName | null {
  const head = qualifiedName.split('.')[0] ?? '';
  return isSchemaName(head) ? head : null;
}
