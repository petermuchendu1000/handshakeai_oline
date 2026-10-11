/**
 * Queries Standing calls on other modules (18 §4.4 step 0; 35 R-085, R-070), as the **owners'** published
 * descriptors. The registry resolves by name and validates the answer against the owner's descriptor, so a local
 * restatement here would only be the type 18 sees — and when the two disagree the call still succeeds and 18
 * either reads `undefined` behind a non-optional type or re-parses a healthy answer as unreadable. Until an owner
 * registers the query, `ctx.query` answers `<MODULE>.QUERY_NOT_REGISTERED` and Standing fails closed where the
 * document says so (assignment needs the conflict facts).
 *
 * Both of 10's descriptors below had the same fields 18 reads, so no conflict fact was ever wrong; 10 answers more
 * than 18 asked for (`staffMemberId` and `managerStaffMemberIds` on the reporting line; `declarationId`,
 * `subjectType`, the subject ids and `kind` on a declaration), and `GetReportingLine` takes `userId` as one of two
 * ways to ask. 18 keeps reading only `managerUserIds` and the declarer's `userId`.
 */
export { GetReportingLine, ListDeclaredConflicts } from '@pantheons/contracts/iam';
