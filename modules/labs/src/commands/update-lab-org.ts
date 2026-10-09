/**
 * `labs.UpdateLabOrg` (13 §5.1.1; L-21 settings, A-07): sector label and region, client-name disclosure (D-74: a
 * `permitted` disclosure needs the written permission file), public display name. Open engagements keep the sector
 * stated at their start (C13): engagements copy the label at definition and freeze it, so nothing else changes.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { CLIENT_NAME_DISCLOSURES, sectorLabelSchema } from '../domain/enums';
import { labsCodes, labsFail } from '../domain/errors';
import { getLabOrg, updateLabOrg } from '../infra/orgs-repo';
import { guarded } from '../infra/sql';
import { isLabOrStaff, requireAccess } from './_shared';

export const UpdateLabOrg = defineCommand({
  name: 'labs.UpdateLabOrg',
  input: z.object({
    labOrgId: z.uuid(),
    lockVersion: z.number().int().nonnegative(),
    sectorLabel: sectorLabelSchema,
    sectorRegion: z.string().regex(/^[A-Z]{2}$/).nullable().default(null),
    clientNameDisclosure: z.enum(CLIENT_NAME_DISCLOSURES),
    disclosurePermissionFileId: z.uuid().nullable().default(null),
    publicDisplayName: z.string().trim().min(1).max(200).nullable().default(null),
    legalName: z.string().trim().min(1).max(300).nullable().default(null),
  }),
  output: z.object({ labOrgId: z.uuid() }),
  consequential: false,
  errors: labsCodes('CLIENT_NAME_NOT_PERMITTED', 'CONFLICT'),
  authorize: (actor) => isLabOrStaff(actor),
  handler: async (ctx, input) => {
    const access = await requireAccess(ctx, { lab: 'org:configure', staff: 'org:configure' }, input.labOrgId);
    if (!access.ok) return access;
    if (input.clientNameDisclosure === 'permitted' && (input.disclosurePermissionFileId === null || input.publicDisplayName === null)) {
      return labsFail('CLIENT_NAME_NOT_PERMITTED', { missing: input.disclosurePermissionFileId === null ? 'permission_file' : 'public_display_name' });
    }
    return ctx.asWriter('labs', async (w) => {
      const org = await getLabOrg(w, input.labOrgId);
      if (!org) return labsFail('NOT_FOUND');
      const updated = await guarded(w, async () =>
        updateLabOrg(w, input.labOrgId, input.lockVersion, {
          sectorLabel: input.sectorLabel, sectorRegion: input.sectorRegion, clientNameDisclosure: input.clientNameDisclosure,
          disclosurePermissionFileId: input.disclosurePermissionFileId, publicDisplayName: input.publicDisplayName, legalName: input.legalName,
        }),
      );
      if (!updated.ok) return updated;
      if (!updated.value) return labsFail('CONFLICT', { lockVersion: org.lockVersion });
      await ctx.recordAudit({ action: 'config_change', objectType: 'lab_org', objectId: org.id, labOrgId: org.id, details: { sector_label: input.sectorLabel, client_name_disclosure: input.clientNameDisclosure } });
      return ok({ labOrgId: org.id });
    });
  },
});
