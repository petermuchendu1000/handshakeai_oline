/** `PATCH /api/work/briefs/:briefId/draft` (15 §4.2): save one answer under optimistic concurrency. */
import type { NextRequest, NextResponse } from 'next/server';
import { SaveDraftAnswer } from '@pantheons/work';
import { runCommandRoute } from '../../../_lib';

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ briefId: string }> }): Promise<NextResponse> {
  const { briefId } = await params;
  return runCommandRoute(request, SaveDraftAnswer, { briefId }, (b, p) => ({
    briefId: p['briefId'],
    tabId: b['tab_id'],
    opId: b['op_id'],
    questionKey: b['question_key'],
    baseRev: b['base_rev'],
    value: b['value'],
    clientSavedAt: b['client_saved_at'] ?? null,
    ...(b['resolution'] === 'keep_local' ? { resolution: 'keep_local' as const } : {}),
  }));
}
