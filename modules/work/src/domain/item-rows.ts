/**
 * The item row and its content validation (15 §2.3.4, §3.1, §4.10), shared by the two commands that create
 * `work.items`.
 *
 * There are exactly two doors into that table and they are deliberately different commands, not one command with
 * a mode (15 §5.1):
 *
 *   `work.ImportItems`             the lab's own content, tenant-scoped, `pool_type = engagement` (§3.2, §4.10).
 *   `work.AddQualificationItems`   our qualification set, tenant-FREE, `pool_type = qualification` (§4.12, C15).
 *
 * What a row IS, and whether its content satisfies the pinned configuration's plugin, is the same question on
 * both doors; who may post it, which pool it lands in and whether it carries a tenant are not. So the row schema
 * and the content validator live here and the tenant rules live in each command, rather than one command growing
 * a `poolType` parameter and two sets of guards that have to be read together to see what it does.
 */
import { z } from 'zod';
import { canonicalJson, sha256Hex } from './jcs';

export const importRowSchema = z.object({
  external_ref: z.string().min(1).max(200).nullable().default(null),
  content: z.record(z.string(), z.unknown()),
  protected_category: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/).nullable().default(null),
  content_note_key: z.string().min(1).max(200).nullable().default(null),
  priority: z.number().int().min(-1000).max(1000).default(0),
});
export type ImportRow = z.infer<typeof importRowSchema>;

/**
 * The same row on a platform set, minus `external_ref`.
 *
 * `external_ref` is the LAB's own id and its whole purpose is the unique index
 * `uq_items__external_ref (lab_org_id, project_id, external_ref)`, which is what makes a re-import idempotent
 * (§2.2, §4.10). On a qualification row `lab_org_id` and `project_id` are both null, so with `MATCH SIMPLE`
 * nulls that index constrains nothing: an `external_ref` accepted here would look like a de-duplication key and
 * silently be none. `z.null()` refuses a non-null value loudly (`WORK.ROW_INVALID` at path `external_ref`)
 * instead of storing a promise the table does not keep. The pool's de-duplication is `content_sha256`, which the
 * command checks itself.
 */
export const qualificationRowSchema = importRowSchema.extend({ external_ref: z.null().default(null) });

export interface RowError {
  readonly row: number;
  readonly path: string;
  readonly code: string;
}

/** Media is accepted only when 26 can vouch for it (scanned clean, under the tenant prefix); until then refused. */
export function fileRefs(content: Record<string, unknown>): string[] {
  const out: string[] = [];
  const walk = (v: unknown, key: string | null) => {
    if (Array.isArray(v)) v.forEach((x) => walk(x, null));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k);
    else if (typeof v === 'string' && key !== null && key.endsWith('file_id')) out.push(v);
  };
  walk(content, null);
  return out;
}

export type ValidatedRow = { readonly ok: true; readonly row: ImportRow; readonly content: Record<string, unknown>; readonly sha: string } | { readonly ok: false; readonly error: RowError };

/**
 * One row, validated the way §4.10 describes it: the row shape, then the plugin's `contentSchema(config)`, then
 * the media and content-note rules, then the canonical content hash. Errors carry a JSON path and a code and
 * never echo the content (§3.2).
 */
export async function validateItemRow(
  rowSchema: typeof importRowSchema | typeof qualificationRowSchema,
  contentSchema: z.ZodType,
  raw: unknown,
  rowNo: number,
): Promise<ValidatedRow> {
  const row = rowSchema.safeParse(raw);
  if (!row.success) return { ok: false, error: { row: rowNo, path: row.error.issues[0]?.path.join('.') ?? '', code: 'WORK.ROW_INVALID' } };
  const content = contentSchema.safeParse(row.data.content);
  if (!content.success) return { ok: false, error: { row: rowNo, path: `content.${content.error.issues[0]?.path.join('.') ?? ''}`, code: 'WORK.CONTENT_INVALID' } };
  if (fileRefs(row.data.content).length > 0) return { ok: false, error: { row: rowNo, path: 'content', code: 'WORK.MEDIA_NOT_VERIFIABLE' } };
  if (row.data.protected_category !== null && row.data.content_note_key === null) return { ok: false, error: { row: rowNo, path: 'content_note_key', code: 'WORK.CONTENT_NOTE_REQUIRED' } };
  const parsed = content.data as Record<string, unknown>;
  return { ok: true, row: row.data, content: parsed, sha: await sha256Hex(canonicalJson(parsed)) };
}
