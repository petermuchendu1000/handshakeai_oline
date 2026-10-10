'use server';

import { OpenPayDispute } from '@pantheons/pay';
import { requireActor } from '@/server/actor';
import { runCommand } from '@/server/composition';
import { finish, str, strings, strOrNull, withQuery } from '../../_lib/server';

const PATH = '/pay/disputes/new';

/**
 * E-32 "Open pay query": pay.OpenPayDispute over the lines the practitioner ticked (17 §4.9). Opening never holds a
 * line, so there is nothing to confirm; on success we land on the pay-queries list with the new query at the top.
 * No line ticked is a form error, not a command error: we send the practitioner back with `error=PAY.NO_LINES` so
 * the page can say which field to fix, rather than letting the command reject an empty array.
 */
export async function openPayDisputeAction(formData: FormData): Promise<void> {
  const statementId = strOrNull(formData, 'statementId');
  const back = withQuery(PATH, statementId ? { statement: statementId } : {});
  const { actor } = await requireActor(PATH);
  const lineIds = strings(formData, 'lineId');
  if (lineIds.length === 0) {
    const { redirect } = await import('next/navigation');
    redirect(withQuery(back, { error: 'PAY.NO_LINES' }));
  }
  const category = str(formData, 'category') as 'time_wrong' | 'rate_wrong' | 'work_missing' | 'held_amount' | 'other';
  const expected = strOrNull(formData, 'expectedAmountMinor');
  const result = await runCommand(OpenPayDispute, actor, {
    lineIds,
    category,
    description: str(formData, 'detail'),
    expectedAmountMinor: expected && /^(0|[1-9][0-9]*)$/.test(expected) ? expected : null,
    statementId,
  });
  await finish(result, actor, back, 'E-32', 'opened', '/pay/disputes');
}
