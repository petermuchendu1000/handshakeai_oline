# RB-FT2 · Delivery (Founding Beta)

*One of the five runbooks `91` §4 names for the Founding Beta ("prepare the batch, release a signed link
and record the lab's acceptance"). Structure per `33` §13, adapted for a procedure. Commands verified
against `21` on 16 October 2026.*

| | |
|---|---|
| When it runs | A delivery is due for the beta engagement — `91` F4 says the beta runs "delivery batches without the lab UI" |
| Commitments relied on | **C16** (segregated per client, pseudonymous, verifiable integrity), C15 and C20 (no direct identifiers, no per-person time in exports), C5/X3 (accepted work keeps its pay; rework never reverses pay) |
| Who | Delivery lead; the lab decides acceptance |
| Pages | A-07 (batches) · L-15/L-16 are the lab's views (not used in the concierge beta) |

## 1. Preconditions

| Check | Command that enforces it |
|---|---|
| A **verified destination** exists | `PrepareBatch` refuses with `DELIVERY.DESTINATION_NOT_VERIFIED`. For the beta the kind is `download`; other kinds are behind v1 flags (`35` R-154) |
| The export schema is **published** and PII-linted | `ConfigureDestination` refuses `DELIVERY.SCHEMA_NOT_PUBLISHED`; `PublishExportSchema` is two-person (delivery lead + `security_admin`) and refuses `DELIVERY.SCHEMA_PII_FIELD` |
| There is something to deliver | `DELIVERY.NOTHING_TO_DELIVER` |
| Only one batch is preparing per project | `DELIVERY.PREPARATION_IN_PROGRESS` |
| Restricted tier? | `MarkBatchReady` refuses unless files are encrypted to a verified lab recipient key (`DELIVERY.RESTRICTED_REQUIRES_LAB_KEY`) |

Parameters that shape the run (`21` §—): `delivery.preparation_lead_business_days` (2),
`delivery.agreement_wait_minutes` (120), `delivery.max_items_per_batch` (50 000),
`delivery.max_file_bytes` (45 000 000 — under the 50 MB Supabase Free upload limit),
`delivery.download_url_ttl_seconds` (300 standard / 120 restricted),
`delivery.acceptance_window_business_days` (the SOW's value; **default 10 when the SOW is silent**),
`delivery.acceptance_reminder_business_days` (2).

## 2. The procedure

1. **Prepare**: `delivery.PrepareBatch` (project, schedule entry, kind). The batch goes `preparing` and
   its Workflow starts. `delivery.plan_batches` normally does this on schedule; run it by hand for a
   one-off.
2. **Exclude anything that should not ship**: `delivery.ExcludeItemFromBatch` with a note, per item.
3. **Criteria and datasheet**: `delivery.RecordCriterionResults` (from the SOW's criteria) and
   `delivery.GenerateDatasheet`. A criterion that cannot be measured raises
   `DELIVERY.CRITERION_UNMEASURABLE` — fix the criterion or the measurement, do not ship without it.
4. **Ready**: `delivery.MarkBatchReady`. It refuses unless every file has its plaintext and object
   SHA-256 recorded and **the manifest is signed** (`DELIVERY.MANIFEST_UNSIGNED`) and the criteria are
   complete. Files are written once (`upsert: false`) and `delivery_files` is append-only.
5. **Release**: `delivery.DeliverBatch`. For a `download` destination the batch becomes `delivered` and
   the datasheet `final`.
6. **The signed link**: the lab (or staff holding the lab membership in the concierge beta) calls
   `delivery.RequestBatchDownload`, which issues a signed URL with the TTL above and audits the
   download to L-19. **No storage policy lets anyone read the `deliveries` bucket directly** — a signed
   URL after a tenant permission check is the only path, and it is refused after `retention_until`
   (`DELIVERY.RETENTION_EXPIRED`). Do not copy files out to send them another way.
7. **Record the acceptance**: `delivery.AcceptBatch` (`accepted` or `accepted_with_note`) or
   `delivery.RequestBatchRework` with the criteria, items and note. These are **lab-role** commands
   (`lab_admin`, `lab_project_manager`, `lab_engineer`) with no staff-on-behalf path; in the concierge
   beta they are run through the lab membership staff hold, with the lab's written decision quoted in
   the note as the evidence. `delivery.AutoAcceptBatch` fires only when the window has passed **and**
   `auto_accept_enabled`.

## 3. Verification

- Batch `accepted` (or `rework_requested`), `accepted_at` set, `delivery.batch.accepted` emitted — 13
  turns it into invoice lines, so an unrecorded acceptance means an unbilled delivery.
- `scheduled_on` and `delivered_at` both recorded; a late schedule entry carries a reason
  (`DELIVERY.REASON_REQUIRED` on `ReviseScheduledDelivery`) — LG-DLV-ONTIME is computed from these.
- The export carries only per-tenant pseudonyms, no names, emails, country, IP, fine-grained timestamps
  or Work log durations (the schema lint enforces it; verify once by eye on the first beta batch).
- The datasheet's small cells are suppressed (`suppressSmallN`).
- Rework, if requested, created new **paid** work in 16 — accepted work keeps its pay (X3).

## 4. Communication

- The lab hears about the delivery through its own notice path; in the concierge beta the delivery lead
  emails the lab and records the reply in the acceptance note.
- Practitioners are never named to the lab: deliveries are pseudonymous (C16), and that is a beta
  control, not a claim.
- A revised schedule date goes to the lab PM with its reason (22 notifies; L-04 shows the reason).

## 5. Record

- None of 21's commands is consequential under `00` §12.1, so they write `platform.audit_log` entries
  mirrored to the tenant's L-19 view rather than Decision Records. The exception is indirect: rework
  may lead to Referee decisions, which 16 records.
- The signed manifest and the per-file hashes are the integrity record; `ExpireBatchDownloads` writes
  the deletion receipt at the SOW retention date.

## Missing values

- `delivery.metadata_retention_years` is "per D-08" — **not published**; see
  `docs/founder_decisions_needed.md`. It must be set before the SOW promises a retention date.
- Whether staff may hold lab memberships for the concierge beta (and under which audit label) is not
  spelled out beyond `91` §4's "Staff operate the lab side"; `21`'s permission table gives
  `AcceptBatch`/`RequestBatchRework` to lab roles only, with no delivery-lead column. Confirm the
  arrangement before the first delivery rather than improvising an actor.
