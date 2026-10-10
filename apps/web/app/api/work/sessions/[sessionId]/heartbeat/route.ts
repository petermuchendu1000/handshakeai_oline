/** `POST /api/work/sessions/:sessionId/heartbeat` (15 §4.5): liveness while counting; refreshes lease and reservation. */
import type { NextRequest, NextResponse } from 'next/server';
import { RecordHeartbeat } from '@pantheons/work';
import { runCommandRoute } from '../../../_lib';

export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }): Promise<NextResponse> {
  const { sessionId } = await params;
  return runCommandRoute(request, RecordHeartbeat, { sessionId }, (b, p) => ({ sessionId: p['sessionId'], tabId: b['tab_id'], clientMonoMs: b['client_mono_ms'] ?? null, visible: b['visible'] !== false }));
}
