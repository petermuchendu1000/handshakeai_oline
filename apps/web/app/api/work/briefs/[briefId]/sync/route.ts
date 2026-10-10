/** `POST /api/work/briefs/:briefId/sync` (15 §4.3): ordered offline flush of events then answer ops. */
import type { NextRequest, NextResponse } from 'next/server';
import { SyncDraft } from '@pantheons/work';
import { runCommandRoute } from '../../../_lib';

export async function POST(request: NextRequest, { params }: { params: Promise<{ briefId: string }> }): Promise<NextResponse> {
  const { briefId } = await params;
  return runCommandRoute(request, SyncDraft, { briefId }, (b, p) => ({
    briefId: p['briefId'],
    tabId: b['tab_id'],
    sessionId: b['session_id'] ?? null,
    ops: Array.isArray(b['ops']) ? b['ops'] : [],
    events: Array.isArray(b['events']) ? b['events'] : [],
  }));
}
