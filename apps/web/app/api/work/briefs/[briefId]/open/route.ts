/**
 * `POST /api/work/briefs/:briefId/open` (15 §4.1 step "open"): move a reserved/rework/set-aside brief to in_progress
 * and open its Work log session. The workspace is an interactive client surface (W §0), so entering it is a client
 * call; §4.2 lists the per-answer and Work log endpoints, and this is the entry companion [decided in build].
 */
import type { NextRequest, NextResponse } from 'next/server';
import { OpenBrief } from '@pantheons/work';
import { runCommandRoute } from '../../../_lib';

export async function POST(request: NextRequest, { params }: { params: Promise<{ briefId: string }> }): Promise<NextResponse> {
  const { briefId } = await params;
  return runCommandRoute(request, OpenBrief, { briefId }, (b, p) => ({ briefId: p['briefId'], tabId: b['tab_id'], clientMonoMs: b['client_mono_ms'] ?? null, ...(b['client_event_id'] ? { clientEventId: b['client_event_id'] } : {}) }));
}
