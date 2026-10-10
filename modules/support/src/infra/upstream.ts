/**
 * Queries of other modules that 24 calls (24 §1 "Depends on").
 *
 * All five are published by their owners, so 24 imports and re-exports the owner's descriptor. The query registry
 * resolves a call by **name** and validates the answer against the **owner's** descriptor
 * (`QueryRegistry.caller` → `executeQuery`), so a local mirror is never checked against the contract: it only
 * decides the type 24 sees, and a mirror that drifts is a run-time defect rather than a type error. The mirrors that
 * stood here had drifted badly:
 *   - `content.SearchHelpArticles` asked for `documentVersionId`, `slug` and `score`, none of which 23 returns
 *     (it answers `documentId`, `versionId`, `route`, `rank`), and sent `audience: 'public'`, which is not one of
 *     23's audiences (`practitioner`, `lab`, `everyone`) — the help search and the AI answer's grounding set would
 *     have read nothing at all.
 *   - `content.GetHelpArticle` was keyed on `slug`, which 23's input does not name, so the key was stripped and both
 *     of 23's optional selectors defaulted to null: E-52 would have shown "article not found" for every article.
 *   - `iam.ListEligibleStaff` could not pass the separation-of-duties exclusions 10 accepts (`subjectPractitionerId`,
 *     `excludeUserIds`), which is exactly what the advocate-exclusion rule needs.
 * Checked by `tooling/arch` check 10.
 *
 * Where a caller degrades (a chip or panel omitted, the AI answer says "no confident answer") it does so on the
 * owner's `Result`, and fails closed where a decision depends on it (advocate exclusions).
 */

/** 10 §5.2 `FindUserByContactHash` (35 R-149): a user only for exactly one verified contact point. */
/** 10 §5.2 `GetDeliveryAddress` (the same descriptor 22 calls). */
/** 10 §5.2 `ListEligibleStaff` (role or permission, with the Ops §0.5 exclusions). */
export { FindUserByContactHash, GetDeliveryAddress, ListEligibleStaff } from '@pantheons/contracts/iam';

/**
 * 23 `SearchHelpArticles` and `GetHelpArticle` (24 §4.1, §4.3, §4.5; E-52).
 *
 * 23 keys help documents by `route` and its search results carry no `slug`, while 24's own published surface
 * (`support.GetHelpArticleView.slug`, `GetHelpHome.articles[].slug`) carries one string per article. 24 therefore
 * uses 23's `route` as that key, and `GetHelpArticleView` looks the article back up by it, so the two round-trip.
 * [reported to 23: publish `slug` on `SearchHelpArticles.results` if the route is not meant to be the key.]
 */
export { SearchHelpArticles, GetHelpArticle } from '@pantheons/contracts/content';
