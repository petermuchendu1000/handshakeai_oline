/**
 * iam.DeclareConflict / iam.EndConflictDeclaration (10 §5.1, §2.2; `35` R-085; Ops §0.5, A-29, E-45).
 *
 * A person declares their own conflict — a staff member, a Panel Lead or a Referee saying "I must not decide
 * about this person, practitioner or organisation". Nobody declares on someone else's behalf: the declarer is
 * always the actor. The rows are append-only, so ending a declaration is a new row pointing at the old one,
 * and `iam.ListDeclaredConflicts` returns only the ones still in force.
 *
 * The subject is a plain id validated by its owner's query at command time (`35` R-021); the note is
 * `pii:indirect` and never leaves 10.
 */
import { defineCommand, fail, isStaff, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { IAM_ERRORS } from '../domain/errors';
import { recordAudit } from '../infra/audit';
import { findDeclaration, insertConflictDeclaration } from '../infra/conflicts-repo';
import { isSignedIn } from './authorize';

export const DeclareConflict = defineCommand({
  name: 'iam.DeclareConflict',
  input: z.object({
    subjectType: z.enum(['user', 'practitioner', 'lab_org']),
    subjectId: z.uuid(),
    kind: z.enum(['personal', 'financial', 'employment', 'other']),
    note: z.string().trim().max(500).nullable().default(null),
  }),
  output: z.object({ declarationId: z.uuid() }),
  consequential: false,
  errors: [IAM_ERRORS.invalidState.code],
  // Staff declare; a practitioner acting as Panel Lead or Referee declares too (10 §6.1 "own").
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    const declarerUserId = ctx.actor.userId as string;
    // Declaring a conflict about yourself says nothing: a person is always excluded from their own case.
    if (input.subjectType === 'user' && input.subjectId === declarerUserId) return fail(IAM_ERRORS.invalidState);
    return ctx.asWriter('iam', async (w) => {
      const declarationId = await insertConflictDeclaration(w, {
        userId: declarerUserId,
        subjectType: input.subjectType,
        subjectId: input.subjectId,
        kind: input.kind,
        note: input.note,
        endsDeclarationId: null,
      });
      await recordAudit(w, {
        action: 'create',
        objectType: 'conflict_declaration',
        objectId: declarationId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: declarerUserId,
        subjectUserId: input.subjectType === 'user' ? input.subjectId : null,
        labOrgId: input.subjectType === 'lab_org' ? input.subjectId : null,
        // Kind only: the note is never audited, because the audit trail is read by more people than 10's query.
        details: { subject_type: input.subjectType, kind: input.kind },
        clientVisibility: 'none',
      });
      return ok({ declarationId });
    });
  },
});

export const EndConflictDeclaration = defineCommand({
  name: 'iam.EndConflictDeclaration',
  input: z.object({ declarationId: z.uuid(), note: z.string().trim().max(500).nullable().default(null) }),
  output: z.object({ declarationId: z.uuid(), endsDeclarationId: z.uuid() }),
  consequential: false,
  errors: [IAM_ERRORS.notFound.code, IAM_ERRORS.invalidState.code],
  authorize: isSignedIn,
  handler: async (ctx, input) => {
    const declarerUserId = ctx.actor.userId as string;
    const existing = await findDeclaration(ctx.tx, input.declarationId);
    if (existing === null) return fail(IAM_ERRORS.notFound);
    // Only the declarer ends their own declaration; staff cannot end someone else's (Ops §0.5).
    if (existing.userId !== declarerUserId && !isStaff(ctx.actor)) return fail(IAM_ERRORS.notFound);
    if (existing.userId !== declarerUserId) return fail(IAM_ERRORS.invalidState);
    if (existing.endedByDeclarationId !== null || existing.endsDeclarationId !== null) return fail(IAM_ERRORS.invalidState);
    return ctx.asWriter('iam', async (w) => {
      const declarationId = await insertConflictDeclaration(w, {
        userId: declarerUserId,
        subjectType: existing.subjectType,
        subjectId: existing.subjectId,
        kind: existing.kind,
        note: input.note,
        endsDeclarationId: input.declarationId,
      });
      await recordAudit(w, {
        action: 'edit',
        objectType: 'conflict_declaration',
        objectId: declarationId,
        correlationId: ctx.actor.correlationId,
        actorKind: ctx.actor.kind,
        actorUserId: declarerUserId,
        details: { change: 'ended', ends_declaration_id: input.declarationId },
        clientVisibility: 'none',
      });
      return ok({ declarationId, endsDeclarationId: input.declarationId });
    });
  },
});
