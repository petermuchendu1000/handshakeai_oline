/**
 * System reads (13 §5.2): GetLabOrgSetup for 10's first-admin invite (S-01) and ExportPractitionerData for 10's
 * exporter registry (E-49, 35 R-125): the practitioner's own engagement-notice acknowledgements only.
 */
import { defineQuery, ok } from '@pantheons/kernel';
import { ExportPractitionerData, GetLabOrgSetup } from '@pantheons/contracts/labs';
import { labsFail } from '../domain/errors';
import { labOrgSetup } from '../infra/orgs-repo';
import { acknowledgementsForPractitioner } from '../infra/engagements-repo';
import { isSystemActor } from '../commands/_shared';

export const getLabOrgSetup = defineQuery(GetLabOrgSetup, {
  authorize: (a) => isSystemActor(a),
  handler: async (ctx, input) => {
    const s = await labOrgSetup(ctx.tx, input.labOrgId);
    if (!s) return labsFail('NOT_FOUND');
    return ok({ labOrgId: s.labOrgId, orgName: s.orgName, legalName: s.legalName, dataRegion: s.dataRegion, defaultSecurityTier: s.defaultSecurityTier, status: s.status, firstAdmin: s.contactEmail && s.contactName ? { email: s.contactEmail, name: s.contactName } : null });
  },
});

export const exportPractitionerData = defineQuery(ExportPractitionerData, {
  authorize: (a, input) => isSystemActor(a) || (a.kind === 'practitioner' && a.practitionerId === input.practitionerId),
  handler: async (ctx, input) => ok({ part: 'labs' as const, acknowledgements: await acknowledgementsForPractitioner(ctx.tx, input.practitionerId) }),
});
