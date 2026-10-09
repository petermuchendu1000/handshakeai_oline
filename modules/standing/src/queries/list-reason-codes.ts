import { ListReasonCodes } from '@pantheons/contracts/standing';
import { defineQuery, ok } from '@pantheons/kernel';
import { publishedVersion, reasonCodesOf } from '../infra/decision-repo';

/** `ListReasonCodes` (18 §5.2): staff and jobs; RLS limits the taxonomy to staff (`actor_kind = staff`) and system. */
export const listReasonCodes = defineQuery(ListReasonCodes, {
  authorize: (actor) => actor.kind === 'staff' || actor.kind === 'system',
  handler: async (ctx, input) => {
    const version = await publishedVersion(ctx.tx);
    if (!version) return ok({ version: null, codes: [] });
    const codes = await reasonCodesOf(ctx.tx, version.id, input.family ?? null);
    return ok({
      version: { versionNo: version.version_no, effectiveFrom: version.effective_from },
      codes: codes.map((c) => ({
        id: c.id, family: c.family, code: c.code, reasonCode: `${c.family}/${c.code}`, practitionerLabelKey: c.practitioner_label_key, description: c.description,
        requiredEvidenceTypes: c.required_evidence_types, minEvidenceCount: c.min_evidence_count, excludedSoleEvidenceSources: c.excluded_sole_evidence_sources,
        standaloneBanned: c.standalone_banned, allowedScopes: c.allowed_scopes, defaultCommitments: c.default_commitments, inFlightPolicy: c.in_flight_policy,
      })),
    });
  },
});
