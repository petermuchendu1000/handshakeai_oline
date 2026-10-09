/**
 * Letter queries (19 §5.2): ListReferenceLetters (E-37 owner list with eligibility), GetReferenceLetter (the letter
 * document view, owner or assigned signer), ListLetterRequestsForSigner (E-45 signing tasks).
 */
import { GetReferenceLetter, ListLetterRequestsForSigner, ListReferenceLetters } from '@pantheons/contracts/record';
import { defineQuery, fail, ok, type Instant } from '@pantheons/kernel';
import { addDays, dayOf } from '../domain/calendar';
import { RECORD_ERRORS } from '../domain/errors';
import { displayCode } from '../domain/verify';
import { findCodeForTarget } from '../infra/codes';
import { findDescription, listCurrentEntries } from '../infra/entries';
import { findLetter, findLetterForRequest, findRequest, listRequests } from '../infra/letters';
import { listAssignments } from '../infra/levels';
import { readText } from '../infra/sql';

import { isPractitionerActor } from './_authz';

export const listReferenceLetters = defineQuery(ListReferenceLetters, {
  authorize: isPractitionerActor,
  handler: async (ctx) => {
    const practitionerId = ctx.actor.practitionerId as string;
    const entries = await listCurrentEntries(ctx.tx, practitionerId);
    const minDays = await ctx.getParameter<number>('record.letter_min_active_days', ctx.now);
    const signDays = await ctx.getParameter<number>('C11.letter_sign_business_days', ctx.now);
    const admitted = (await listAssignments(ctx.tx, practitionerId)).find((a) => a.direction === 'initial')?.effective_at ?? null;
    const completed = entries.some((e) => e.entry_type === 'engagement' && e.status === 'final');
    const eligibleFrom = admitted && minDays.ok ? addDays(dayOf(admitted as Instant), Number(minDays.value.value)) : null;
    const eligible = completed || (eligibleFrom !== null && eligibleFrom <= dayOf(ctx.now));
    const coverable = [];
    for (const e of entries.filter((x) => x.status === 'final' && (x.entry_type === 'engagement' || x.entry_type === 'level'))) {
      const d = e.record_description_id ? await findDescription(ctx.tx, e.record_description_id) : null;
      coverable.push({ lineageId: e.lineage_id, entryType: e.entry_type, title: d?.title ?? (typeof e.facts['level_code'] === 'string' ? (e.facts['level_code'] as string) : null), fieldId: e.field_id });
    }
    const requests = await listRequests(ctx.tx, { practitionerId });
    const out = [];
    for (const r of requests) {
      const letter = await findLetterForRequest(ctx.tx, r.id);
      const code = letter?.status === 'signed' ? await findCodeForTarget(ctx.tx, 'reference_letter', letter.id) : null;
      out.push({
        requestId: r.id,
        fieldId: r.field_id,
        purpose: r.purpose,
        status: r.status,
        signer: r.signer_user_id ? { userId: r.signer_user_id, name: null, levelCode: null } : null,
        signByOn: r.sign_by_on,
        requestedAt: r.created_at,
        declineReasonCode: r.decline_reason_code,
        declineText: await readText(ctx.tx, r.decline_text_sha256),
        alternativeOffered: r.alternative_offered,
        letterId: letter?.id ?? null,
        letterVerifyCode: code ? displayCode(code.code) : null,
        coveredLineageIds: r.covered_lineage_ids,
      });
    }
    return ok({ eligible, eligibleFrom: completed ? null : eligibleFrom, coverable, requests: out, signBusinessDays: signDays.ok ? Number(signDays.value.value) : null });
  },
});

export const getReferenceLetter = defineQuery(GetReferenceLetter, {
  authorize: isPractitionerActor,
  handler: async (ctx, input) => {
    const l = await findLetter(ctx.tx, input.letterId);
    const r = l ? await findRequest(ctx.tx, l.request_id) : null;
    if (!l || !r) return fail(RECORD_ERRORS.notFound);
    const mode = r.practitioner_id === ctx.actor.practitionerId ? 'owner' : r.signer_user_id === ctx.actor.userId ? 'signer' : null;
    if (mode === null) return fail(RECORD_ERRORS.notFound);
    const body = l.status === 'signed' ? await readText(ctx.tx, l.body_sha256) : l.draft_body;
    const code = l.status === 'signed' ? await findCodeForTarget(ctx.tx, 'reference_letter', l.id) : null;
    return ok({
      mode,
      letterId: l.id,
      requestId: r.id,
      status: l.status,
      requestStatus: r.status,
      purpose: r.purpose,
      body,
      claims: l.claims,
      signerRoleLabel: l.signer_role_label,
      signedAt: l.signed_at,
      verifyCode: code ? displayCode(code.code) : null,
      lockVersion: l.lock_version,
      noteToSigner: mode === 'signer' ? await readText(ctx.tx, r.note_to_signer_sha256) : null,
      hasPdf: l.pdf_file_id !== null,
    });
  },
});

export const listLetterRequestsForSigner = defineQuery(ListLetterRequestsForSigner, {
  authorize: isPractitionerActor,
  handler: async (ctx) => {
    const rows = await listRequests(ctx.tx, { signerUserId: ctx.actor.userId as string, statuses: ['with_signer', 'drafting'] });
    const out = [];
    for (const r of rows) {
      const l = await findLetterForRequest(ctx.tx, r.id);
      out.push({ requestId: r.id, letterId: l?.id ?? null, purpose: r.purpose, status: r.status, signByOn: r.sign_by_on, fieldId: r.field_id, coveredCount: r.covered_lineage_ids.length });
    }
    return ok(out);
  },
});

