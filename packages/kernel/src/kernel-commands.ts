/**
 * The kernel commands (03 §2.6 rule 3, 00 §2): the only synchronous cross-module writes. They run in
 * the caller's transaction as `security definer` functions and call no module, so the synchronous
 * command graph stays acyclic. The module-boundary checks allow exactly this list.
 */
export const KERNEL_COMMANDS = {
  standing: ['RecordDecision', 'AttachEvidence', 'OpenAccountReview', 'ImposeRestriction', 'LiftRestriction'],
  platform: [
    'StreamDecryptedFile',
    'RemoveDocument',
    'AppendOutbox',
    'RecordAudit',
    'StartClock',
    'PauseClock',
    'ResumeClock',
    'StopClock',
    'ExtendClock',
    'RegisterUpload',
    'FinaliseUpload',
    'IssueSignedUrl',
    'RequestFileDeletion',
    'SetFileRetention',
    'RecordDeletionReceipt',
    'IndexDocument',
    'CheckRateLimit',
    'ClaimIdempotencyKey',
    'CompleteIdempotencyKey',
  ],
} as const;

/** Kernel read helpers (03 §2.6 rule 3). */
export const KERNEL_READ_HELPERS = ['platform.IsUnderLegalHold', 'platform.PreviewDueAt', 'app.uuid_v5'] as const;

export const KERNEL_COMMAND_NAMES: ReadonlySet<string> = new Set(
  Object.entries(KERNEL_COMMANDS).flatMap(([schema, names]) => names.map((n) => `${schema}.${n}`)),
);

export function isKernelCommand(qualifiedName: string): boolean {
  return KERNEL_COMMAND_NAMES.has(qualifiedName);
}
