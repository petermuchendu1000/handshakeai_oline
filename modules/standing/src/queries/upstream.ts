/**
 * Queries Standing calls on other modules whose typed descriptors are not yet in @pantheons/contracts. Names are the
 * documented ones (18 §4.4 step 0; 35 R-085, R-070); the shapes are the minimum Standing needs and are reported to
 * their owners. Until an owner registers the query, `ctx.query` answers `<MODULE>.QUERY_NOT_REGISTERED` and Standing
 * fails closed where the document says so (assignment needs the conflict facts).
 */
import { queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';

/** `iam.GetReportingLine`: who the user reports to (rule `reports_to_original_decider`). */
export const GetReportingLine = queryDescriptor({
  name: 'iam.GetReportingLine',
  input: z.object({ userId: z.uuid() }),
  output: z.object({ userId: z.uuid(), managerUserIds: z.array(z.uuid()) }),
});

/** `iam.ListDeclaredConflicts`: staff who declared a conflict with a practitioner (rule `declared_conflict`). */
export const ListDeclaredConflicts = queryDescriptor({
  name: 'iam.ListDeclaredConflicts',
  input: z.object({ practitionerId: z.uuid() }),
  output: z.array(z.object({ userId: z.uuid(), declaredAt: z.string() })),
});
