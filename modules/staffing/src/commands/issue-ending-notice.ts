/**
 * staffing.IssueEndingNotice (14 §3.13; the IssueEndingNoticesWorkflow step, system). Recomputes wind-down at issue
 * and fails closed (X8); quality endings open an account review through 18 in the same transaction (C4, I-16);
 * DR `ENG-END/<code>`; SLA-NOTICE starts; the placement moves to `ending`. A refusal leaves the notice untouched:
 * the workflow pass marks it `blocked` with the code.
 */
import { defineCommand, ok } from '@pantheons/kernel';
import { z } from 'zod';
import { isSystemActor } from '../domain/authz';
import { STAFFING_ERRORS } from '../domain/errors';
import { issueOne } from './_endings';

export const IssueEndingNotice = defineCommand({
  name: 'staffing.IssueEndingNotice',
  input: z.object({ endingNoticeId: z.uuid() }),
  output: z.object({ issued: z.boolean() }),
  // DR on issue; an already-issued notice is a no-op without one.
  consequential: false,
  commitments: ['C2', 'C4'],
  errors: [STAFFING_ERRORS.windDownUnavailable.code, STAFFING_ERRORS.accountReviewUnavailable.code],
  authorize: isSystemActor,
  handler: async (ctx, input) => {
    const r = await issueOne(ctx, input.endingNoticeId);
    return r.ok ? ok(r.value) : r;
  },
});
