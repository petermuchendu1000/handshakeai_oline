/**
 * Module 21 Delivery & Datasets: typed query descriptors (21 §5.2). Other modules call these through the kernel
 * QueryRegistry; the implementations live in `@pantheons/delivery` (queries/).
 */
import { queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';

const uuid = z.uuid();

/** `GetBatchItemIds` (16 agreement, L-11/L-13 batch filter): item IDs and verdict versions of a batch. */
export const GetBatchItemIds = queryDescriptor({
  name: 'delivery.GetBatchItemIds',
  input: z.object({ batchId: uuid }),
  output: z.object({ batchId: uuid, projectId: uuid, labOrgId: uuid, items: z.array(z.object({ itemId: uuid, itemVerdictId: uuid, verdictVersionNo: z.number().int().positive() })) }),
  errors: ['DELIVERY.NOT_FOUND'],
});
