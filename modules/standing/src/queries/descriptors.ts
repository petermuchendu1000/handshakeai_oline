/**
 * Standing-internal query descriptors (not part of the public contract): used only by Standing's own flows.
 * Public descriptors live in @pantheons/contracts/standing (descriptors.ts).
 */
import { queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';

/** Anchored days whose latest OpenTimestamps proof is still pending a Bitcoin attestation (31 §6.4 upgrade loop). */
export const ListPendingOtsUpgrades = queryDescriptor({
  name: 'standing.ListPendingOtsUpgrades',
  input: z.object({ limit: z.number().int().min(1).max(31).default(14) }),
  output: z.array(z.object({ chainDayId: z.uuid(), chainDay: z.string(), dayRootSha256: z.string(), receiptBase64: z.string() })),
});
