-- module: iam
-- class: expand
-- forward-fix: the check is widened, never narrowed; a later migration may widen it further or add a status.
--
-- `iam.lab_memberships` forbids the one transition 10's own state machine requires of a pending invitation.
--
--   ck_lab_memberships__user_id: check (status = 'invited' or user_id is not null)
--
-- A pending membership has `user_id = null` by design — the invitee has never signed in, which is the whole
-- point of `ResendLabInvitation` sending them a link. But 10 §3.5 line 943 is
-- `invited --> removed : RevokeLabInvitation or invitation expired`, §5.1 line 1568 gives `RevokeLabInvitation`
-- as "`revoked`; membership `removed`", and line 1608 gives `ExpireLabInvitations` as "the pending membership
-- `removed`". Every one of those writes `status = 'removed'` on a row whose `user_id` is still null, and the
-- constraint refuses it.
--
-- So **a pending invitation can never be withdrawn or lapse.** `RevokeLabInvitation` and the hourly
-- `iam.expire_invitations` job both fail, and because a check violation aborts the transaction the caller sees
-- `IAM.INTERNAL` rather than anything actionable. S-05's "ask the admin to invite you again" state is
-- unreachable, and an expired invitation stays acceptable past its expiry because the row never leaves
-- `invited`. Found by `modules/iam/test/integration/lab-access.int.test.ts` (the resend/revoke and
-- invitation-expiry cases), which had never been run before today.
--
-- Deleting the row instead is not available: 10 §3.4 line 536 says `removed` is "terminal, kept for audit".
--
-- WIDENING, NOT NARROWING, hence `expand`: every row that satisfied the old check satisfies the new one, so
-- there is nothing to backfill and nothing to validate. `removed` joins `invited` as a status that may hold a
-- null user; `active`, `suspended` and every other status still require one, which is the invariant the
-- constraint exists for — a membership that grants access must name the person it grants it to.

alter table iam.lab_memberships drop constraint ck_lab_memberships__user_id;

alter table iam.lab_memberships
  add constraint ck_lab_memberships__user_id
  check (status in ('invited', 'removed') or user_id is not null);

comment on constraint ck_lab_memberships__user_id on iam.lab_memberships is
  'A membership that grants access names its person. `invited` has no user yet (the invitee has never signed in) and `removed` may never have had one, because 10 §3.5 takes a pending invitation straight to `removed` when it is revoked or expires.';

select platform.apply_schema_ownership('iam');
