-- module: iam
-- class: reference
-- forward-fix: reference rows are insert-or-update by natural key and never deleted; a later reference migration corrects a row.
--
-- The one Decision Record subject type module 10 passes that nobody registered. `iam.ResetMfaForUser`
-- (`modules/iam/src/commands/mfa.ts`) records `ACCESS/mfa_reset` with `subject: { type: 'user', id }`, and
-- `20261010510000_standing_decision_subject_type_registry.sql` turned the old check constraint into
--   fk_decision_records__subject_type foreign key (subject_type) references standing.decision_subject_types (code)
-- while registering only 10's `access_grant`, `access_review_item` and `staff_member`. So the DR insert fails on
-- the foreign key and a security admin cannot reset two-step sign-in for a locked-out account at all — with an
-- error naming a constraint rather than a cause, which is the failure mode 35 R-112 and `tooling/arch` check 9
-- exist to catch. `pnpm arch:graph` reports it as its single error, which is what failed `verify` on this branch.
--
-- The command's own comment already cited a migration for this by name
-- (`20261011100100_iam_decision_subject_type_user.sql`) and no such file was ever written; this is that file,
-- timestamped after the migrations already applied rather than before them, and the comment now names it.
--
-- WHY `user` AND NOT `practitioner`. The subject of an MFA reset is the **account**, not the person's work
-- identity: the decision is about who may sign in. It has to be recordable for a lab member or a staff member
-- who has no `profile.practitioners` row at all, so `practitioner` (registered, and reserved by 18 §2.2 for
-- decisions about a practitioner's standing) cannot carry it. Both types therefore exist and mean different
-- things, which is what the registry's `note` is for (35 R-112 pattern: each module adds its own row in its own
-- reference migration).

insert into standing.decision_subject_types (code, owning_module, note) values
  ('user', 'iam', 'used by iam: the sign-in account, not the practitioner (iam.ResetMfaForUser)')
on conflict (code) do update set
  owning_module = excluded.owning_module, note = excluded.note;
