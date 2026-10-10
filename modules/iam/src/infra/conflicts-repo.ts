/** SQL for iam.conflict_declarations (10 §2.2, append-only; `35` R-085). */
import { sqlOf } from '@pantheons/db';
import type { DbTransaction } from '@pantheons/kernel';

export interface DeclarationRow {
  readonly declarationId: string;
  readonly userId: string;
  readonly subjectType: 'user' | 'practitioner' | 'lab_org';
  readonly subjectId: string;
  readonly kind: 'personal' | 'financial' | 'employment' | 'other';
  readonly endsDeclarationId: string | null;
  /** The later row that ended this one, if any (a declaration is in force while both are null). */
  readonly endedByDeclarationId: string | null;
  readonly recordedAt: string;
}

export async function findDeclaration(tx: DbTransaction, declarationId: string): Promise<DeclarationRow | null> {
  const rows = await sqlOf(tx)<
    { id: string; user_id: string; subject_type: DeclarationRow['subjectType']; subject_id: string; kind: DeclarationRow['kind']; ends_declaration_id: string | null; ended_by: string | null; recorded_at: Date }[]
  >`
    select cd.id, cd.user_id, cd.subject_type, cd.subject_id, cd.kind, cd.ends_declaration_id,
           (select e.id from iam.conflict_declarations e where e.ends_declaration_id = cd.id) as ended_by,
           cd.recorded_at
      from iam.conflict_declarations cd
     where cd.id = ${declarationId}`;
  const r = rows[0];
  if (!r) return null;
  return {
    declarationId: r.id,
    userId: r.user_id,
    subjectType: r.subject_type,
    subjectId: r.subject_id,
    kind: r.kind,
    endsDeclarationId: r.ends_declaration_id,
    endedByDeclarationId: r.ended_by,
    recordedAt: r.recorded_at.toISOString(),
  };
}

export async function insertConflictDeclaration(
  writer: DbTransaction,
  input: {
    readonly userId: string;
    readonly subjectType: 'user' | 'practitioner' | 'lab_org';
    readonly subjectId: string;
    readonly kind: 'personal' | 'financial' | 'employment' | 'other';
    readonly note: string | null;
    readonly endsDeclarationId: string | null;
  },
): Promise<string> {
  const rows = await sqlOf(writer)<{ id: string }[]>`
    insert into iam.conflict_declarations (user_id, subject_type, subject_id, kind, note, ends_declaration_id, recorded_by)
    values (${input.userId}, ${input.subjectType}, ${input.subjectId}, ${input.kind}, ${input.note},
            ${input.endsDeclarationId}, ${input.userId})
    returning id`;
  const id = rows[0]?.id;
  if (id === undefined) throw new Error('iam.DeclareConflict: declaration row not inserted');
  return id;
}

export interface OwnDeclarationView {
  readonly declarationId: string;
  readonly subjectType: 'user' | 'practitioner' | 'lab_org';
  readonly subjectId: string;
  readonly kind: 'personal' | 'financial' | 'employment' | 'other';
  readonly note: string | null;
  readonly declaredAt: string;
  readonly inForce: boolean;
}

/** The actor's own declarations, including the note (only the declarer ever sees it). RLS restricts the rows. */
export async function listOwnDeclarations(tx: DbTransaction, limit: number): Promise<OwnDeclarationView[]> {
  const rows = await sqlOf(tx)<
    { id: string; subject_type: OwnDeclarationView['subjectType']; subject_id: string; kind: OwnDeclarationView['kind']; note: string | null; recorded_at: Date; in_force: boolean }[]
  >`
    select cd.id, cd.subject_type, cd.subject_id, cd.kind, cd.note, cd.recorded_at,
           (cd.ends_declaration_id is null
            and not exists (select 1 from iam.conflict_declarations e where e.ends_declaration_id = cd.id)) as in_force
      from iam.conflict_declarations cd
     order by cd.recorded_at desc
     limit ${limit}`;
  return rows.map((r) => ({
    declarationId: r.id,
    subjectType: r.subject_type,
    subjectId: r.subject_id,
    kind: r.kind,
    note: r.note,
    declaredAt: r.recorded_at.toISOString(),
    inForce: r.in_force,
  }));
}
