/** Job names of 19 §7 (each a `platform.schedules` row run as `systemActor(<job>)`). */
export const RECORD_JOBS = {
  refreshEntryFacts: 'record.refresh_entry_facts',
  finaliseSweep: 'record.finalise_sweep',
  evaluateLevelCriteria: 'record.evaluate_level_criteria',
  lapseRecordDescriptions: 'record.lapse_record_descriptions',
  remindDescriptionApprovers: 'record.remind_description_approvers',
  assignLetterSigners: 'record.assign_letter_signers',
  letterSigningWatch: 'record.letter_signing_watch',
  renderLetterPdf: 'record.render_letter_pdf',
  renderRecordPdf: 'record.render_record_pdf',
  expireShareLinks: 'record.expire_share_links',
  purgeEphemeralLinks: 'record.purge_ephemeral_links',
  rebuildLevelProjections: 'record.rebuild_level_projections',
  verifySignatureSample: 'record.verify_signature_sample',
  resignCodes: 'record.resign_codes',
  eraseAfterDeletion: 'record.erase_after_deletion',
  promotionClockWatch: 'record.promotion_clock_watch',
} as const;
