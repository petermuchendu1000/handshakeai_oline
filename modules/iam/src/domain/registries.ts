/**
 * The two **code-declared registries** module 10 owns (`35` R-123, R-125; 10 §4.7 item 3, §4.8 item 1).
 *
 * They are code, not configuration, because a module that silently drops off the list would make a deletion
 * "complete" without erasing, or an export "ready" without a part. A module is added here in the same pull
 * request that adds its eraser handler or its `ExportPractitionerData` query, and the integration test
 * `iam.closure_closed_only_with_all_receipts` reads this list, so forgetting one fails the suite rather than
 * a person's deletion.
 */

/**
 * Every module that holds personal data about a practitioner and must erase or redact it when
 * `iam.account_deletion.completed` fans out (10 §4.7 item 3; 13 added in integration round 2 for
 * engagement-notice acknowledgements). Each writes `platform.RecordDeletionReceipt(kind =
 * 'account_deletion', …)` with status `erased`, `scheduled` or `held`; the closure reaches `closed` only when
 * every one of them has (I-10-18).
 *
 * `iam` is on the list because IAM erases its own rows and writes its own receipt, which is the receipt whose
 * `ref` the signed-out confirmation page shows (D-08).
 */
export const ERASER_MODULES = [
  'iam',
  'profile',
  'vetting',
  'labs',
  'staffing',
  'work',
  'quality',
  'pay',
  'standing',
  'record',
  'comms',
  'content',
  'support',
  'ops',
  'platform',
] as const;

export type EraserModule = (typeof ERASER_MODULES)[number];

/**
 * Every module that contributes a part to the E-49 export (10 §4.8 item 1, `34` §9.4). A registered exporter
 * that fails blocks `ready`: the 48-hour promise is a promise about the **whole** archive, so a missing part
 * is a missed promise, not a smaller download.
 *
 * Lab content (item text) is never exported: submissions carry the practitioner's own answers and clause
 * citations only (C16 recipe protection), which the archive's README states.
 */
export const EXPORTER_MODULES = [
  'iam',
  'profile',
  'vetting',
  'labs',
  'staffing',
  'work',
  'quality',
  'pay',
  'standing',
  'record',
  'comms',
  'content',
  'support',
  'ops',
  'platform',
] as const;

export type ExporterModule = (typeof EXPORTER_MODULES)[number];

/** The query each exporter implements (`34` §9.4): `<schema>.ExportPractitionerData(practitionerId)`. */
export function exportQueryName(module: ExporterModule): `${ExporterModule}.ExportPractitionerData` {
  return `${module}.ExportPractitionerData`;
}

/**
 * Which modules still owe a receipt for a closure. The caller passes the modules that have one; anything on
 * the registry and not in that set is still outstanding, and the closure stays `erasing` (I-10-18).
 */
export function outstandingErasers(received: readonly string[]): EraserModule[] {
  const have = new Set(received);
  return ERASER_MODULES.filter((m) => !have.has(m));
}
