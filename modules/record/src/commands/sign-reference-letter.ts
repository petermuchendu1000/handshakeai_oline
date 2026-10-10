/**
 * record.SignReferenceLetter (19 §3.7, §4.6 items 2–4; C10, C11; REC-12): the assigned signer signs. Guards: the
 * claim tracer (every factual sentence maps to a claim whose entry is still current), the banned-word lint, the typed
 * signature equals the signer's verified professional name (D-69) and the signer is still eligible. The body is
 * frozen in record_texts with the signature block, DR `RECORD/sign_letter`, a private `reference_letter` entry, the
 * letter's verify code, and `record.letter.signed` (22 notice; 17 accrues the signer's paid unit, R-111).
 */
import { RecordLetterSigned } from '@pantheons/contracts/record';
import { defineCommand, ok, toUuid } from '@pantheons/kernel';
import { z } from 'zod';
import { businessDaysBetween, dayOf } from '../domain/calendar';
import { RECORD_ERRORS } from '../domain/errors';
import { claimsForBody, letterBannedFindings, signatureMatches, traceClaims } from '../domain/letters';
import { isLevelCode, LEVEL_LABEL } from '../domain/levels';
import { findCurrentVersion, findDescription } from '../infra/entries';
import { holderName, issueVerifyCode } from '../infra/issue-code';
import { findLetter, findRequest, setLetterEntryLineage, signLetter, updateRequest } from '../infra/letters';
import { putText } from '../infra/sql';
import { ProfileGetRecordHolder } from '../infra/upstream';
import { decide } from './_ops/decisions';
import { writeNewEntry } from './_ops/entries';
import { eligibleSigners, fieldTree } from './_ops/letters';
import { fail, isPractitioner, ownPractitionerId, params, typed } from './_support';

export const SignReferenceLetter = defineCommand({
  name: 'record.SignReferenceLetter',
  input: z.object({ letterId: z.uuid(), typedSignature: z.string().trim().min(2).max(200), lockVersion: z.number().int().nonnegative() }),
  output: z.object({ letterId: z.uuid(), entryLineageId: z.uuid(), codeIssued: z.boolean() }),
  consequential: true,
  reasonFamily: 'RECORD',
  commitments: ['C10', 'C11'],
  errors: ['RECORD.LETTER_CLAIM_UNTRACEABLE', 'RECORD.BANNED_WORDS', 'RECORD.SIGNATURE_NAME_MISMATCH', 'RECORD.SIGNER_NOT_ELIGIBLE', 'RECORD.NOT_ASSIGNED_SIGNER'],
  authorize: isPractitioner,
  handler: async (ctx, input) => {
    const signerPractitionerId = ownPractitionerId(ctx);
    const l = await findLetter(ctx.tx, input.letterId);
    const r = l ? await findRequest(ctx.tx, l.request_id) : null;
    if (!l || !r || r.signer_user_id !== ctx.actor.userId) return fail(RECORD_ERRORS.notAssignedSigner);
    if (l.status !== 'draft' || r.status !== 'drafting' || l.draft_body === null) return fail(RECORD_ERRORS.letterAlreadyDecided);

    const body = l.draft_body;
    const claims = claimsForBody(body, l.claims);
    // A signed letter must state at least one claim: `ck_reference_letters__signed` requires
    // `jsonb_array_length(claims) >= 1`. `claimsForBody` can legitimately answer none — the basis sentence is
    // excluded by name and every digit-bearing sentence is excluded from `signer_opinion`, so a body that is only
    // the basis sentence, or only figures matching no stored claim, yields an empty list. Writing it violated the
    // constraint, aborting the transaction so the signer saw `RECORD.INTERNAL {"sqlstate":"25P02"}` rather than
    // being told the letter says nothing traceable.
    if (claims.length === 0) return fail({ ...RECORD_ERRORS.letterClaimUntraceable, details: { reason: 'no_claims_in_body' } });
    for (const c of claims) {
      if (c.entry_lineage_id === null) continue;
      const current = await findCurrentVersion(ctx.tx, c.entry_lineage_id);
      if (!current || current.status !== 'final') return fail({ ...RECORD_ERRORS.letterClaimUntraceable, details: { claim: c.claim_key } });
    }
    const titles: string[] = [];
    const clientNames: string[] = [];
    for (const lineageId of r.covered_lineage_ids) {
      const e = await findCurrentVersion(ctx.tx, lineageId);
      const d = e?.record_description_id ? await findDescription(ctx.tx, e.record_description_id) : null;
      if (d) titles.push(d.title);
      if (d?.client_display_name) clientNames.push(d.client_display_name);
    }
    const untraceable = traceClaims(body, claims, { titles, clientNames });
    if (untraceable.length > 0) return fail({ ...RECORD_ERRORS.letterClaimUntraceable, details: { sentences: untraceable.length } });
    if (letterBannedFindings(body).length > 0) return fail(RECORD_ERRORS.bannedWords);

    const me = await ctx.query(ProfileGetRecordHolder, ctx.tx, { practitionerIds: [signerPractitionerId] });
    const myName = me.ok ? (me.value[0]?.verifiedName ?? null) : null;
    if (myName === null || !signatureMatches(input.typedSignature, myName)) return fail(RECORD_ERRORS.signatureNameMismatch);
    const p = await params(ctx, ['record.letter_signer_max_open']);
    if (!p.ok) return p;
    const eligible = await eligibleSigners(ctx, r.practitioner_id, r.field_id, p.value['record.letter_signer_max_open'] + 1);
    if (!eligible.ok) return eligible;
    const me2 = eligible.value.find((s) => s.userId === ctx.actor.userId);
    if (!me2) return fail(RECORD_ERRORS.signerNotEligible);
    const tree = await fieldTree(ctx);
    const roleLabel = `${isLevelCode(me2.levelCode) ? LEVEL_LABEL[me2.levelCode] : me2.levelCode}${tree.label.get(me2.fieldId) ? `, ${tree.label.get(me2.fieldId)}` : ''}`;
    const finalBody = `${body}\n\n${myName}\n${roleLabel}`;
    const holder = await holderName(ctx, r.practitioner_id);
    const signedOn = dayOf(ctx.now);

    return ctx.asWriter('record', async (w) => {
      const dr = await decide(ctx, {
        action: 'RECORD/sign_letter',
        reasonCode: 'RECORD/letter_signed',
        reasoning: 'Reference letter signed by a same-field signer; every factual claim traces to a Practice Record entry.',
        subject: { type: 'reference_letter', id: l.id },
        subjectPractitionerId: r.practitioner_id,
        actorFieldId: me2.fieldId,
        commitments: ['C10', 'C11'],
      });
      if (!dr.ok) return dr;
      const bodySha = await putText(w, 'letter_body', finalBody, r.practitioner_id);
      const typedSha = await putText(w, 'typed_signature', input.typedSignature, r.practitioner_id);
      const signed = await signLetter(w, l.id, input.lockVersion, { bodySha, claims, signerUserId: ctx.actor.userId as string, signerRoleLabel: roleLabel, typedSha, drId: toUuid(dr.value.decisionRecordId) });
      if (!signed) return fail(RECORD_ERRORS.conflict);
      if (!(await updateRequest(w, r.id, ['drafting'], { status: 'signed', decidedDrId: toUuid(dr.value.decisionRecordId) }))) return fail(RECORD_ERRORS.conflict);
      const written = await writeNewEntry(ctx, w, {
        entryType: 'reference_letter',
        status: 'final',
        sourceType: 'reference_letter',
        sourceId: l.id,
        practitionerId: r.practitioner_id,
        fieldId: r.field_id,
        engagementId: null,
        recordDescriptionId: null,
        descriptionState: null,
        role: null,
        startedOn: signedOn,
        endedOn: null,
        facts: { signer_role: roleLabel.split(',')[0] ?? roleLabel, signer_level: me2.levelCode, signed_on: signedOn },
        holderName: holder,
        visibility: 'private',
      });
      if (!written.ok) return written;
      await setLetterEntryLineage(w, l.id, written.value.entry.lineage_id);
      const code = await issueVerifyCode(w, { type: 'reference_letter', id: l.id }, { now: ctx.now, holderName: holder });
      if (!code.ok && code.error.code !== RECORD_ERRORS.noActiveSigningKey.code) return code;
      const emitted = await ctx.emit(
        RecordLetterSigned,
        {
          letter_id: typed.letter(l.id),
          request_id: typed.request(r.id),
          entry_id: typed.entry(written.value.entry.id),
          business_days_to_sign: r.signer_assigned_at ? businessDaysBetween(dayOf(r.signer_assigned_at), signedOn) : null,
        },
        { aggregateId: l.id, subjectPractitionerId: r.practitioner_id, decisionRecordId: dr.value.decisionRecordId },
      );
      if (!emitted.ok) return emitted;
      return ok({ letterId: l.id, entryLineageId: written.value.entry.lineage_id, codeIssued: code.ok });
    });
  },
});
