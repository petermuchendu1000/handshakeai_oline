/**
 * Queries of other modules that 24 calls (24 §1 "Depends on"), as descriptors in the shape their documents give.
 * 10 (FindUserByContactHash, GetDeliveryAddress, ListEligibleStaff) and 23 (SearchHelpArticles, GetHelpArticle) have
 * not published typed descriptors yet; the callers degrade (a chip or panel is omitted, the AI answer says "no
 * confident answer") or fail closed where a decision depends on them (advocate exclusions).
 */
import { queryDescriptor } from '@pantheons/kernel';
import { z } from 'zod';

const uuid = z.uuid();

/** 10 §5.2 `FindUserByContactHash` (35 R-149): a user only for exactly one verified contact point. */
export const FindUserByContactHash = queryDescriptor({
  name: 'iam.FindUserByContactHash',
  input: z.object({ addressSha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  output: z.object({ userId: uuid, actorKind: z.enum(['practitioner', 'lab_member', 'staff']), practitionerId: uuid.nullable(), labOrgId: uuid.nullable() }).nullable(),
});

/** 10 §5.2 `GetDeliveryAddress` (the same descriptor 22 calls). */
export const GetDeliveryAddress = queryDescriptor({
  name: 'iam.GetDeliveryAddress',
  input: z.object({ userId: uuid.optional(), practitionerId: uuid.optional(), staffMemberId: uuid.optional(), channel: z.enum(['email', 'sms', 'in_app']) }),
  output: z
    .object({
      userId: uuid,
      recipientKind: z.enum(['practitioner', 'lab_member', 'staff']),
      practitionerId: uuid.nullable(),
      labOrgId: uuid.nullable(),
      locale: z.string(),
      timeZone: z.string(),
      address: z.string().nullable(),
      addressSha256: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
      contactPointId: uuid.nullable(),
      changedAt: z.string().nullable(),
      closed: z.boolean(),
    })
    .nullable(),
});

/** 10 §5.2 `ListEligibleStaff` (the same descriptor 22 calls). */
export const ListEligibleStaff = queryDescriptor({
  name: 'iam.ListEligibleStaff',
  input: z.object({ role: z.string(), labOrgId: uuid.nullable().optional(), projectId: uuid.nullable().optional(), fieldId: uuid.nullable().optional() }),
  output: z.object({ staff: z.array(z.object({ userId: uuid, staffMemberId: uuid, firstName: z.string().nullable().optional() })) }),
});

/** 23 `SearchHelpArticles` (24 §4.1, §4.3): published help articles ranked for a query. */
export const SearchHelpArticles = queryDescriptor({
  name: 'content.SearchHelpArticles',
  input: z.object({ query: z.string().min(1).max(500), audience: z.enum(['practitioner', 'lab', 'public']).default('practitioner'), limit: z.number().int().min(1).max(20).default(5), pageId: z.string().optional() }),
  output: z.object({
    results: z.array(z.object({ documentVersionId: uuid, slug: z.string(), title: z.string(), snippet: z.string(), score: z.number(), bodyText: z.string().optional(), category: z.string().optional() })),
  }),
});

/** 23 `GetHelpArticle` (E-52 article view). */
export const GetHelpArticle = queryDescriptor({
  name: 'content.GetHelpArticle',
  input: z.object({ slug: z.string().min(1).max(200) }),
  output: z.object({ documentVersionId: uuid, slug: z.string(), title: z.string(), summary: z.string().nullable(), bodyMarkdown: z.string(), category: z.string().nullable(), accountPanels: z.array(z.string()) }).nullable(),
});
