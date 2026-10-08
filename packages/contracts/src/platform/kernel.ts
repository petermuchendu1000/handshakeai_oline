/**
 * Platform kernel commands (03 §2.6 rule 3, 26 §5.1) as typed descriptors. Inputs follow 26 §4.5
 * (clock signature) and 26 §5.1 "Input (key fields)"; outputs the documents do not specify are open.
 */
import { commandDescriptor } from '@pantheons/kernel';
import { z } from 'zod';

const id = z.string().min(1);

/** `StartClock({ clockCode, subjectType, subjectId, labOrgId?, subjectPractitionerId?, calendarContext, dueAt? })` (26 §4.5 step 1). */
export const StartClock = commandDescriptor({
  name: 'platform.StartClock',
  input: z.object({
    clockCode: z.string().regex(/^SLA-[A-Z0-9-]+$/),
    subjectType: z.string().min(1),
    subjectId: id,
    labOrgId: id.optional(),
    subjectPractitionerId: id.optional(),
    calendarContext: z.unknown(),
    dueAt: z.iso.datetime({ offset: true }).optional(),
    startDecisionRecordId: id.optional(),
  }),
  output: z.unknown(),
  kernel: true,
  errors: ['PLATFORM.CLOCK_ALREADY_OPEN', 'PLATFORM.PARAMETER_MISSING', 'PLATFORM.CALENDAR_INCOMPLETE'],
});

/** `PauseClock(clockId, reasonCode, decisionRecordId)` (26 §5.1). */
export const PauseClock = commandDescriptor({
  name: 'platform.PauseClock',
  input: z.object({ clockId: id, reasonCode: z.string().min(1), decisionRecordId: id }),
  output: z.unknown(),
  kernel: true,
  errors: ['PLATFORM.PAUSE_REASON_NOT_ALLOWED', 'PLATFORM.PAUSE_REQUIRES_DR'],
});

/** `ResumeClock(clockId, decisionRecordId)` (26 §5.1). */
export const ResumeClock = commandDescriptor({
  name: 'platform.ResumeClock',
  input: z.object({ clockId: id, decisionRecordId: id }),
  output: z.unknown(),
  kernel: true,
});

/** `StopClock(clockId or subject, stopReason)` (26 §5.1); the outcome is computed, never passed (26 §4.5 step 5). */
export const StopClock = commandDescriptor({
  name: 'platform.StopClock',
  input: z.union([
    z.object({ clockId: id, stopReason: z.string().min(1) }),
    z.object({ subjectType: z.string().min(1), subjectId: id, clockCode: z.string().min(1), stopReason: z.string().min(1) }),
  ]),
  output: z.unknown(),
  kernel: true,
});

/** `ExtendClock(clockId, newDueAt, reasonCode, decisionRecordId)` (26 §5.1, R-113). */
export const ExtendClock = commandDescriptor({
  name: 'platform.ExtendClock',
  input: z.object({ clockId: id, newDueAt: z.iso.datetime({ offset: true }), reasonCode: z.string().min(1), decisionRecordId: id }),
  output: z.unknown(),
  kernel: true,
  errors: ['PLATFORM.EXTENSION_REASON_NOT_ALLOWED', 'PLATFORM.PAUSE_REQUIRES_DR'],
});

/** `CheckRateLimit(policyKey, subjectKey)` (26 §4.9 step 2). */
export const CheckRateLimit = commandDescriptor({
  name: 'platform.CheckRateLimit',
  input: z.object({ policyKey: z.string().min(1), subjectKey: z.string().min(1) }),
  output: z.unknown(),
  kernel: true,
});

/** `ClaimIdempotencyKey(scope, command, key, requestSha256)` (26 §4.9 step 3). */
export const ClaimIdempotencyKey = commandDescriptor({
  name: 'platform.ClaimIdempotencyKey',
  input: z.object({ scope: z.string().min(1), command: z.string().min(1), key: z.string().min(1), requestSha256: z.string().regex(/^[0-9a-f]{64}$/) }),
  output: z.unknown(),
  kernel: true,
  errors: ['PLATFORM.IDEMPOTENCY_KEY_REUSED'],
});

export const kernelCommands = [StartClock, PauseClock, ResumeClock, StopClock, ExtendClock, CheckRateLimit, ClaimIdempotencyKey] as const;
