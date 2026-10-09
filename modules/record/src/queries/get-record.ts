/**
 * record.GetRecord (19 §5.2; E-35, E-15): masthead (verified name, headline level, fields, credentials live from 11),
 * summary figures, current entries with description state, codes and visibility, level history, letters, the sharing
 * pause, snapshots and aggregate counts. Owner, or staff with `record:read` (masked, RLS). Pay never appears (REC-3).
 */
import { GetRecord } from '@pantheons/contracts/record';
import { defineQuery, ok } from '@pantheons/kernel';
import { isLevelCode, type LevelCode } from '../domain/levels';
import { lookupCountsForPractitioner } from '../infra/codes';
import { findSettings } from '../infra/entries';
import { listSignedLetters } from '../infra/letters';
import { listAssignments } from '../infra/levels';
import { listSnapshots } from '../infra/sharing';
import { StaffingCountDirectoryViews } from '../infra/upstream';
import { codeView, entryViews, masthead } from './_views';

export const getRecord = defineQuery(GetRecord, {
  authorize: (actor, input) => (actor.kind === 'practitioner' && actor.practitionerId !== undefined) || (actor.kind === 'staff' && input.practitionerId !== undefined),
  handler: async (ctx, input) => {
    const practitionerId = input.practitionerId ?? (ctx.actor.practitionerId as string);
    const settings = await findSettings(ctx.tx, practitionerId);
    const { views, codes } = await entryViews(ctx.tx, practitionerId);
    const lastUpdated = views.map((v) => v.finalisedAt).filter((x): x is string => x !== null).sort().at(-1) ?? settings?.updated_at ?? null;
    const head = await masthead(ctx, practitionerId, settings?.record_ref ?? '', settings?.hidden_credential_ids ?? [], lastUpdated, false);
    const engagements = views.filter((v) => v.entryType === 'engagement' && v.status === 'final');
    const reviewN = engagements.reduce((s, v) => s + Number(v.facts['review_n'] ?? 0), 0);
    const weighted = engagements.reduce((s, v) => s + Number(v.facts['review_agreement_bps'] ?? 0) * Number(v.facts['review_n'] ?? 0), 0);
    const letters = await listSignedLetters(ctx.tx, practitionerId);
    const codeOfLetter = new Map(codes.filter((c) => c.target_type === 'reference_letter').map((c) => [c.target_id, c]));
    const views30 = await ctx.query(StaffingCountDirectoryViews, ctx.tx, { practitionerId, from: `${ctx.now.slice(0, 7)}-01`, to: ctx.now.slice(0, 10) });
    const lookups = (await lookupCountsForPractitioner(ctx.tx, practitionerId)).reduce((s, r) => s + r.lookups, 0);
    const hours = engagements.reduce((s, v) => s + Number(v.facts['hours_logged'] ?? 0), 0);
    return ok({
      masthead: head,
      summary: {
        engagementsCompleted: engagements.length,
        briefsAccepted: engagements.reduce((s, v) => s + Number(v.facts['briefs_accepted'] ?? 0), 0),
        reviewAgreementBps: reviewN > 0 ? Math.round(weighted / reviewN) : null,
        reviewN,
        fieldCount: head.fields.length,
        hoursLogged: settings?.show_hours ? hours : null,
      },
      entries: views,
      letters: letters.map((l) => ({ letterId: l.id, signerRoleLabel: l.signer_role_label, signedAt: l.signed_at, purpose: l.purpose, verifyCode: codeView(codeOfLetter.get(l.id)) })),
      levelHistory: (await listAssignments(ctx.tx, practitionerId))
        .filter((a) => isLevelCode(a.level_code))
        .map((a) => ({ fieldId: a.field_id, levelCode: a.level_code as LevelCode, previousLevelCode: (a.previous_level_code ?? null) as LevelCode | null, direction: a.direction, source: a.source, effectiveAt: a.effective_at })),
      sharing: {
        paused: settings?.pause_new_public_sharing ?? false,
        pausedSince: settings?.pause_started_at ?? null,
        defaultVisibility: settings?.default_visibility ?? 'private',
        settingsLockVersion: settings?.lock_version ?? 0,
        showHours: settings?.show_hours ?? false,
      },
      snapshots: (await listSnapshots(ctx.tx, practitionerId)).map((s) => ({ snapshotId: s.id, renderStatus: s.render_status, recordedAt: s.recorded_at })),
      directoryViewsThisMonth: views30.ok && views30.value.tracked ? views30.value.count : null,
      verifyLookups: lookups,
    });
  },
});
