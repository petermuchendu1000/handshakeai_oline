-- module: staffing (14)
-- class: expand
-- forward-fix: widening only -- the column becomes nullable and the check gains an `is null` arm. No row is
-- rewritten and nothing that could insert before can fail now. `staffing.demand_forecasts` stays write-once; the
-- append-only trigger and `staffing.record_forecast_actual` are untouched.
--
-- `staffing.demand_forecasts.median_weekly_seconds_per_active` records h_med, which 14 section 4.2 defines as the
-- "median worked weekly hours per active member, trailing 8 weeks (fallback alpha x median declared)". Both the
-- measurement and the fallback need somebody on the panel: a panel with no worked history and no declared member
-- hours -- which is every panel on the day it is created -- has NEITHER, so h_med is unknown. The column was
-- `not null` with `check (median_weekly_seconds_per_active > 0)`, so the unknown had nowhere to go, and
-- `computeForecast` filled it with `Math.max(1, ...)`: one second.
--
-- That is not a cosmetic default. N(w) = max(0, floor((D(w) - C(w)) / h_med)) is the number of PLACES the week's
-- gap supports, so an h_med of one second makes N(w) the gap expressed in seconds. Measured on a clean
-- 137-migration database with the seeded slice world: an empty panel with 72,000 signed-SOW seconds a week (20
-- hours, one engagement, eight places) produced `new_places_forecast = 72000` for every week of the horizon, and
-- `SetPanelIntake` would have written `places_recommended = 72000` into `staffing.intake_settings` and shown it to
-- supply ops on A-05 as the recommendation. C7 Work-First Intake exists to stop exactly that -- admitting
-- practitioners there is no work for -- and section 4.2's own rule is that a recommendation is never above zero
-- without a forecast.
--
-- No document states an assumed weekly-hours-per-practitioner for a panel with no history, and inventing one
-- would be inventing the figure the whole recommendation is scaled by (CLAUDE.md principle 5). So 14 records the
-- unknown as an unknown: `median_weekly_seconds_per_active` is null for a run with no basis for h_med, the
-- week's `new_places_forecast` is 0 alongside it, and a human who wants places opened anyway goes through the
-- second approver holding `intake:approve` that section 3.1 and section 4.2 already require above the
-- recommendation. The demand, capacity, availability factor and published expected wait are unchanged and still
-- written: the demand is real, which is the point of Work-First Intake.
--
-- Owed by the founder (reported in `docs/founder_decisions_needed.md`): the weekly hours per practitioner the
-- forecast should assume for a panel with no worked history, if a zero recommendation is not the wanted
-- behaviour. One number, or "zero is correct".
--
-- RLS: unchanged. No policy, grant, trigger or index is touched, and the table keeps `scope:staff` with its
-- existing `panels:read`-gated select policy.

alter table staffing.demand_forecasts
  alter column median_weekly_seconds_per_active drop not null;

alter table staffing.demand_forecasts
  drop constraint ck_demand_forecasts__median;

alter table staffing.demand_forecasts
  add constraint ck_demand_forecasts__median
  check (median_weekly_seconds_per_active is null or median_weekly_seconds_per_active > 0);

-- `internal` first, and that prefix is load-bearing rather than decoration: `staffing.demand_forecasts` carries
-- `pii:tagged`, and `platform.catalogue.pii_tags_complete` (33 §6.4, 00 §14) requires every column of such a
-- table to open with one of `pii:direct|pii:sensitive|pii:indirect|tenant:confidential|internal|public`. Replacing
-- the comment without it made this the ONE column in the whole database without a classification and turned that
-- assertion red. Every sibling column on this table is `internal`, and h_med is an aggregate of worked seconds
-- across a panel, never a per-person figure (C20), so `internal` is what it was and what it stays.
comment on column staffing.demand_forecasts.median_weekly_seconds_per_active is
  'internal. h_med (14 section 4.2): median worked weekly seconds per active member, trailing 8 weeks, or alpha x median declared. Null when the panel has neither worked history nor declared member hours, in which case new_places_forecast is 0 because the gap cannot be converted into places.';
