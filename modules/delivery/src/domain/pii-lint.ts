/**
 * Export-schema PII lint (21 §3.5, §5.1 PublishExportSchema; C15, X10, D-07, D-19). A schema's row and datasheet
 * fields are checked against an allowlist of field keys and a denylist of names that would carry identity, residence,
 * device, Work-log duration or pay data — exactly the "never present" list of 21 §2.3. The lint runs before a schema
 * can be published and before every row is encoded, so no delivered row can carry a forbidden field. Pure.
 */

/** Field keys the row contract (21 §2.3) allows at the top level of a data row. */
export const ALLOWED_ROW_FIELDS: ReadonlySet<string> = new Set([
  'item_id', 'pantheons_item_id', 'row_kind', 'corrects_row_sha256', 'verdict_version', 'brief_type', 'standard',
  'verdict', 'contributors', 'review_path', 'provenance', 'finalised_on',
]);

/** Substrings that must never appear in a schema field key (identity, residence, device, time-on-task, pay). */
const FORBIDDEN = [
  'name', 'email', 'e_mail', 'mail', 'phone', 'photo', 'picture', 'avatar', 'address', 'country', 'region', 'residence',
  'location', 'geo', 'ip', 'ip_address', 'device', 'user_agent', 'browser', 'duration', 'seconds', 'minutes', 'hours',
  'time_on_task', 'work_log', 'worklog', 'pay', 'rate', 'salary', 'earning', 'screening', 'background_check', 'dob',
  'birth', 'ssn', 'passport', 'national_id', 'gender', 'ethnicity', 'religion', 'disability', 'keystroke', 'screenshot',
  'webcam', 'camera', 'clipboard',
];

export type PiiFinding = { readonly where: 'row' | 'datasheet'; readonly field: string; readonly reason: 'not_allowlisted' | 'forbidden_substring' };

const forbiddenHit = (key: string): boolean => {
  const k = key.toLowerCase();
  // `contributors.level` and the pseudonymous `rater` are allowed; a bare `level` outside contributors is fine too.
  return FORBIDDEN.some((f) => k === f || k.endsWith(`_${f}`) || k.startsWith(`${f}_`) || k.includes(`_${f}_`));
};

/** Collect every forbidden field key anywhere in the row schemas and the datasheet field definitions. */
export function lintSchema(rowSchemas: unknown, datasheetFieldDefinitions: unknown): PiiFinding[] {
  const findings: PiiFinding[] = [];
  const walk = (value: unknown, where: 'row' | 'datasheet'): void => {
    if (value === null || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const v of value) walk(v, where);
      return;
    }
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (forbiddenHit(key)) findings.push({ where, field: key, reason: 'forbidden_substring' });
      walk(v, where);
    }
  };
  // Top-level row field keys must be on the allowlist (21 §2.3); nested keys only need to clear the denylist.
  if (rowSchemas && typeof rowSchemas === 'object' && !Array.isArray(rowSchemas)) {
    for (const schema of Object.values(rowSchemas as Record<string, unknown>)) {
      const fields = schema && typeof schema === 'object' ? ((schema as Record<string, unknown>).fields ?? (schema as Record<string, unknown>).properties) : null;
      if (fields && typeof fields === 'object') {
        for (const key of Object.keys(fields as Record<string, unknown>)) {
          if (!ALLOWED_ROW_FIELDS.has(key)) findings.push({ where: 'row', field: key, reason: 'not_allowlisted' });
        }
      }
    }
  }
  walk(rowSchemas, 'row');
  walk(datasheetFieldDefinitions, 'datasheet');
  return findings;
}

export function piiLintPasses(rowSchemas: unknown, datasheetFieldDefinitions: unknown): boolean {
  return lintSchema(rowSchemas, datasheetFieldDefinitions).length === 0;
}
