/**
 * The erasable text companion `vetting.vetting_texts` (00 §8.4, 31 §8.2 M8): append-only rows reference free text
 * by a salted SHA-256. The salt is 16 random bytes from `gen_random_uuid()`; the hash is computed in SQL so it
 * always satisfies `ck_vetting_texts__hash`.
 */
import type { DbTransaction } from '@pantheons/kernel';
import { sql } from './rows';

export type TextKind = 'decision_reasoning' | 'what_would_change' | 'criterion_reason' | 'result_summary' | 'band_override_reason' | 'requested_item' | 'case_note_export';

/** Stores a text as the writer and returns its hash. */
export async function putText(writer: DbTransaction, kind: TextKind, body: string, practitionerId: string | null): Promise<string> {
  const rows = await sql(writer)<{ sha256: string }[]>`
    with s as (select uuid_send(gen_random_uuid()) as salt)
    insert into vetting.vetting_texts (sha256, salt, kind, body, practitioner_id, recorded_by)
    select encode(sha256(s.salt || convert_to(${body}, 'UTF8')), 'hex'), s.salt, ${kind}, ${body}, ${practitionerId}, app.uid()
      from s
    returning sha256`;
  const hash = rows[0]?.sha256;
  if (!hash) throw new Error('vetting_texts insert returned no hash');
  return hash;
}

/** Bodies by hash, read through RLS as the caller (owner or staff policy). Erased texts are simply absent. */
export async function readTexts(tx: DbTransaction, hashes: readonly (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(hashes.filter((h): h is string => h !== null))];
  if (wanted.length === 0) return new Map();
  const s = sql(tx);
  const rows = await s<{ sha256: string; body: string }[]>`select sha256, body from vetting.vetting_texts where sha256 = any(${s.array(wanted)}::char(64)[])`;
  return new Map(rows.map((r) => [r.sha256, r.body]));
}
