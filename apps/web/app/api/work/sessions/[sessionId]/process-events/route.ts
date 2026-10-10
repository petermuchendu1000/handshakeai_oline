/** `POST /api/work/sessions/:sessionId/process-events` (15 §4.5, C16/A-15): content-free authenticity evidence. */
import type { NextRequest, NextResponse } from 'next/server';
import { RecordProcessEvent } from '@pantheons/work';
import { runCommandRoute } from '../../../_lib';

export async function POST(request: NextRequest, { params }: { params: Promise<{ sessionId: string }> }): Promise<NextResponse> {
  const { sessionId } = await params;
  return runCommandRoute(request, RecordProcessEvent, { sessionId }, (b, p) => ({
    sessionId: p['sessionId'],
    tabId: b['tab_id'],
    clientEventId: b['client_event_id'],
    type: b['type'],
    questionKey: b['question_key'] ?? null,
    charCount: b['char_count'] ?? null,
    outcome: b['outcome'] ?? null,
    criticNoteId: b['critic_note_id'] ?? null,
  }));
}
