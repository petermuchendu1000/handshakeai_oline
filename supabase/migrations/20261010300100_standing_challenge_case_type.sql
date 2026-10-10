-- module: standing
-- class: expand
-- forward-fix: the case-type list only grows; a type is never removed while rows of it exist.
--
-- `challenge` as a conflict-exclusion case type (18 §4.4, 35 R-085). 16 §4.2 excludes people from deciding a
-- challenge, and until now `standing.conflict_exclusions` admitted only 18's own case types, so a challenge could
-- record none: Quality fell back to referral links alone and a declared conflict never reached a challenge
-- assignment. `standing.compute_conflict_exclusions` and `standing.get_conflict_exclusions` are already generic in
-- `p_case_type` and `writer_quality` already holds execute on the reader, so only the check constraint changes.

alter table standing.conflict_exclusions
  drop constraint ck_conflict_exclusions__case_type;
alter table standing.conflict_exclusions
  add constraint ck_conflict_exclusions__case_type
  check (case_type in ('account_review','appeal','promotion_application','ts_case','challenge'));

comment on constraint ck_conflict_exclusions__case_type on standing.conflict_exclusions is
  'The cases 18 computes exclusions for (18 §4.4): its own reviews and appeals, 19 promotions, 25 T&S cases and 16 challenges.';
