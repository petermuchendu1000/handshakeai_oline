/**
 * Queries 22 calls in other modules (22 §8: 10 recipients and addresses, 23 copy gates, owners' facts queries).
 *
 * Every one of these is now published by its owner in `@pantheons/contracts/<owner>`, so 22 imports and re-exports
 * the owner's descriptor rather than mirroring it: the query registry resolves by **name** and validates the answer
 * against the **owner's** descriptor (`QueryRegistry.caller` → `executeQuery`), so a local copy is never checked
 * against anything — it only decides the type 22 sees. A local copy that drifts is therefore a run-time defect and
 * not a type error. (The mirrors that stood here until now had drifted: the local `content.GetCopyGate` variant enum
 * read `pre_live` where 23 answers `prelive`, so a gate that is not live would have failed every `=== 'pre_live'`
 * test; `iam.GetContactPointConsents` was missing the two consent instants, and `iam.ListEligibleStaff` could not
 * pass the separation-of-duties exclusions 10 accepts.) Checked by `tooling/arch` check 10.
 *
 * A query no module registered answers `<MODULE>.QUERY_NOT_REGISTERED`; Notify then fails closed with
 * `COMMS.RECIPIENTS_UNAVAILABLE` (dependency) and the event is retried (22 §8 "Query failure → retry").
 */

/** 10 §5.2: the verified primary email or phone for one message (system only, audited). */
/** 10 §5.2: channel availability and consent per user (E-48 SMS column, S-29). */
/** 10 §5.2: members of a tenant with role and project scope, as a system caller. */
/** 10 §5.2: active staff holding a role in a client and field scope (exclusions per Ops §0.5). */
export { GetDeliveryAddress, GetContactPointConsents, ListLabMembers, ListEligibleStaff } from '@pantheons/contracts/iam';

/** 23 §5.2: a gate exists and renders `live` or `prelive` per 25's claimability (fails closed to pre-live). */
export { GetCopyGate } from '@pantheons/contracts/content';
