/**
 * Module 21 Delivery & Datasets: typed query descriptors (21 §5.2). Other modules call these through the kernel
 * QueryRegistry; the implementations live in `@pantheons/delivery` (queries/). Lab-facing shapes carry no
 * practitioner identity — only batch metadata, checksums and statuses.
 */
import { queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';

const uuid = z.uuid();
const instant = z.iso.datetime({ offset: true });
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** `GetBatchItemIds` (16 agreement, L-11/L-13 batch filter): item IDs and verdict versions of a batch. */
export const GetBatchItemIds = queryDescriptor({
  name: 'delivery.GetBatchItemIds',
  input: z.object({ batchId: uuid }),
  output: z.object({ batchId: uuid, projectId: uuid, labOrgId: uuid, items: z.array(z.object({ itemId: uuid, itemVerdictId: uuid, verdictVersionNo: z.number().int().positive() })) }),
  errors: ['DELIVERY.NOT_FOUND'],
});

const batchRow = z.object({
  batchId: uuid, ref: z.string(), kind: z.string(), status: z.string(), format: z.string(), itemCount: z.number().int(), correctionCount: z.number().int(),
  briefTypes: z.array(z.string()), standardVersionIds: z.array(uuid), fileCount: z.number().int(), totalBytes: z.number().int(), manifestSha256: z.string().nullable(),
  securityTier: z.string(), deliveredAt: instant.nullable(), acceptanceDueAt: instant.nullable(), acceptedAt: instant.nullable(), retentionUntil: date, filesDeletedAt: instant.nullable(),
  supersededByBatchId: uuid.nullable(), supersedesBatchId: uuid.nullable(), preparationErrorCode: z.string().nullable(),
});

/** `ListDeliveries` (L-15, A-07 Deliveries tab): settings strip, batches table, cumulative panel. */
export const ListDeliveries = queryDescriptor({
  name: 'delivery.ListDeliveries',
  input: z.object({ projectId: uuid.optional(), labOrgId: uuid.optional() }),
  output: z.object({
    destinations: z.array(z.object({ destinationId: uuid, name: z.string(), kind: z.string(), status: z.string(), format: z.string(), securityTier: z.string(), exportSchemaVersion: z.string().nullable() })),
    batches: z.array(batchRow),
    cumulative: z.object({ itemsDelivered: z.number().int(), sowPlannedItems: z.number().int().nullable(), nextDeliveryOn: date.nullable() }),
  }),
});

/** `GetBatch` (L-16, L-15 modal, API). */
export const GetBatch = queryDescriptor({
  name: 'delivery.GetBatch',
  input: z.object({ batchId: uuid }),
  output: batchRow
    .extend({
      projectId: uuid,
      criteria: z.array(z.object({ criterionKey: z.string(), operator: z.string(), thresholdInt: z.number().int().nullable(), measuredInt: z.number().int().nullable(), met: z.boolean() })),
      files: z.array(z.object({ pathInBatch: z.string(), role: z.string(), briefType: z.string().nullable(), rowCount: z.number().int().nullable(), sizeBytes: z.number().int(), encryption: z.string() })),
      exclusions: z.array(z.object({ itemId: uuid, reason: z.string() })),
      datasheet: z.object({ datasheetId: uuid, versionNo: z.number().int(), status: z.string() }).nullable(),
    })
    .nullable(),
});

/** `GetDatasheet` (L-16, API): current final or draft datasheet content. */
export const GetDatasheet = queryDescriptor({
  name: 'delivery.GetDatasheet',
  input: z.object({ batchId: uuid }),
  output: z.object({ datasheetId: uuid, versionNo: z.number().int(), status: z.string(), content: z.record(z.string(), z.unknown()), markdown: z.string() }).nullable(),
});

/** `GetDeliverySchedule` (L-04, A-07): schedule rows with derived status and late flag. */
export const GetDeliverySchedule = queryDescriptor({
  name: 'delivery.GetDeliverySchedule',
  input: z.object({ projectId: uuid }),
  output: z.array(z.object({ entryId: uuid, sequenceNo: z.number().int(), plannedOn: date, revisedOn: date.nullable(), revisionReason: z.string().nullable(), plannedItemCount: z.number().int(), briefTypes: z.array(z.string()), status: z.string(), late: z.boolean(), batchId: uuid.nullable() })),
});

/** `GetNextDeliveries` (L-01): per project next delivery date and batches awaiting acceptance. */
export const GetNextDeliveries = queryDescriptor({
  name: 'delivery.GetNextDeliveries',
  input: z.object({ labOrgId: uuid.optional() }),
  output: z.array(z.object({ projectId: uuid, nextDeliveryOn: date.nullable(), nextStatus: z.string().nullable(), awaitingAcceptance: z.array(z.object({ batchId: uuid, ref: z.string(), acceptanceDueAt: instant.nullable() })) })),
});

/** `ListDestinations` (L-15, L-17). */
export const ListDestinations = queryDescriptor({
  name: 'delivery.ListDestinations',
  input: z.object({ projectId: uuid.optional(), labOrgId: uuid.optional() }),
  output: z.array(z.object({ destinationId: uuid, name: z.string(), kind: z.string(), status: z.string(), format: z.string(), securityTier: z.string(), recipientFingerprints: z.array(z.string()).nullable(), requiresSecurityApproval: z.boolean(), securityApproved: z.boolean(), lastVerificationError: z.string().nullable() })),
});

/** `GetDeliveryControlRoom` (A-07): staff view of batches by status, preparing errors, late entries. */
export const GetDeliveryControlRoom = queryDescriptor({
  name: 'delivery.GetDeliveryControlRoom',
  input: z.object({ projectId: uuid.optional() }),
  output: z.object({
    byStatus: z.record(z.string(), z.number().int()),
    preparingErrors: z.array(z.object({ batchId: uuid, ref: z.string(), preparationErrorCode: z.string() })),
    lateEntriesWithoutReason: z.array(z.object({ entryId: uuid, projectId: uuid, plannedOn: date })),
    failedDestinations: z.array(z.object({ destinationId: uuid, name: z.string(), lastVerificationError: z.string().nullable() })),
  }),
});

/** `ListDeletionCertificates` (L-20 via 26). */
export const ListDeletionCertificates = queryDescriptor({
  name: 'delivery.ListDeletionCertificates',
  input: z.object({ labOrgId: uuid.optional(), projectId: uuid.optional() }),
  output: z.array(z.object({ batchId: uuid, ref: z.string(), filesDeletedAt: instant, deletionReceiptId: uuid.nullable() })),
});

export const queryDescriptors = [
  GetBatchItemIds, ListDeliveries, GetBatch, GetDatasheet, GetDeliverySchedule, GetNextDeliveries, ListDestinations, GetDeliveryControlRoom, ListDeletionCertificates,
] as const;
