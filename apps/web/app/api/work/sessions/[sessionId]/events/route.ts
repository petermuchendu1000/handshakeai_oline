/** `POST /api/work/sessions/:sessionId/events` (15 §4.5): online Work log events (focus, pause, held, add time). */
import type { NextRequest, NextResponse } from 'next/server';
import { RecordWorkLogEvent } from '@pantheons/work';
import { runCommandRoute } from '../../../_lib';

export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }): Promise<NextResponse> {
  const { sessionId } = await params;
  return runCommandRoute(request, RecordWorkLogEvent, { sessionId }, (b, p) => ({ sessionId: p['sessionId'], tabId: b['tab_id'], events: Array.isArray(b['events']) ? b['events'] : [] }));
}
