/**
 * record.GetSharingSettings (19 §5.2; E-36): settings, handle state, entries with visibility and named-credit
 * availability, active links (never tokens; "Copy link" decrypts one through GetShareLinkToken), snapshots and the
 * live preview model identical to the public page's entries.
 */
import { GetShareLinkToken, GetSharingSettings } from '@pantheons/contracts/record';
import { defineQuery, fail, ok } from '@pantheons/kernel';
import { RECORD_ERRORS } from '../domain/errors';
import { findSettings } from '../infra/entries';
import { recordPorts } from '../infra/runtime';
import { findHandle, findLink, listLinks, listSnapshots } from '../infra/sharing';
import { isPractitionerActor } from './_authz';
import { codeView, entryViews } from './_views';

export const getSharingSettings = defineQuery(GetSharingSettings, {
  authorize: isPractitionerActor,
  handler: async (ctx) => {
    const practitionerId = ctx.actor.practitionerId as string;
    const settings = await findSettings(ctx.tx, practitionerId);
    const { views, codes } = await entryViews(ctx.tx, practitionerId);
    const handle = await findHandle(ctx.tx, practitionerId);
    const sections = settings?.public_sections ?? ['masthead'];
    const sectionOf = (t: string) => (t === 'engagement' ? 'engagements' : t === 'qualification' ? 'qualifications' : t === 'level' ? 'levels' : 'reference_letters');
    const preview = views
      .filter((v) => v.status === 'final' && v.visibility === 'public' && sections.includes(sectionOf(v.entryType)))
      .map((v) => {
        const facts = { ...v.facts };
        if (!(settings?.show_hours && v.showHours)) delete facts['hours_logged'];
        return {
          lineageId: v.lineageId,
          entryType: v.entryType,
          title: v.title,
          sectorLabel: v.sectorLabel,
          clientDisplayName: v.namedCreditAvailable && v.showClientName ? v.clientDisplayName : null,
          startedOn: v.startedOn,
          endedOn: v.endedOn,
          role: v.role,
          facts,
          verifyCode: v.verifyCode?.status === 'valid' ? v.verifyCode.code : null,
        };
      });
    const snapshotCode = new Map(codes.filter((c) => c.target_type === 'record_snapshot').map((c) => [c.target_id, c]));
    return ok({
      recordRef: settings?.record_ref ?? '',
      defaultVisibility: settings?.default_visibility ?? 'private',
      publicSections: sections,
      showHours: settings?.show_hours ?? false,
      showReviewSummariesPublicly: settings?.show_review_summaries_publicly ?? false,
      hiddenCredentialIds: settings?.hidden_credential_ids ?? [],
      paused: settings?.pause_new_public_sharing ?? false,
      settingsLockVersion: settings?.lock_version ?? 0,
      handle: handle ? { handle: handle.handle, status: handle.status, isIndexable: handle.is_indexable } : null,
      entries: views,
      links: (await listLinks(ctx.tx, practitionerId)).map((l) => ({
        shareLinkId: l.id,
        kind: l.kind,
        sections: l.sections,
        itemCount: l.item_count,
        createdAt: l.created_at,
        expiresAt: l.expires_at,
        maxViews: l.max_views,
        viewCount: l.view_count,
        status: l.status,
      })),
      snapshots: (await listSnapshots(ctx.tx, practitionerId)).map((s) => ({ snapshotId: s.id, renderStatus: s.render_status, recordedAt: s.recorded_at, verifyCode: codeView(snapshotCode.get(s.id)) })),
      preview: { entries: preview },
    });
  },
});

export const getShareLinkToken = defineQuery(GetShareLinkToken, {
  authorize: isPractitionerActor,
  handler: async (ctx, input) => {
    const link = await findLink(ctx.tx, input.shareLinkId);
    if (!link || link.practitioner_id !== ctx.actor.practitionerId || link.status !== 'active') return fail(RECORD_ERRORS.notFound);
    try {
      const token = await recordPorts().tokens.decrypt(new Uint8Array(link.token_ciphertext), `record.share_links.token_ciphertext:${link.id}`);
      return ok({ token });
    } catch {
      return fail(RECORD_ERRORS.encryptionUnavailable);
    }
  },
});
