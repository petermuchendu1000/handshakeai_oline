/** `POST /api/work/briefs/:briefId/lease` (15 §4.2): claim or take over the single-writer draft lease. */
import type { NextRequest, NextResponse } from 'next/server';
import { ClaimDraftLease } from '@pantheons/work';
import { runCommandRoute } from '../../../_lib';

export async function POST(request: NextRequest, { params }: { params: Promise<{ briefId: string }> }): Promise<NextResponse> {
  const { briefId } = await params;
  return runCommandRoute(request, ClaimDraftLease, { briefId }, (b, p) => ({ briefId: p['briefId'], tabId: b['tab_id'], force: b['force'] === true }));
}
