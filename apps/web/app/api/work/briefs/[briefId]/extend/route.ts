/** `POST /api/work/briefs/:briefId/extend` (W §0.13 "Keep holding"): extend the reservation window. */
import type { NextRequest, NextResponse } from 'next/server';
import { ExtendReservation } from '@pantheons/work';
import { runCommandRoute } from '../../../_lib';

export async function POST(request: NextRequest, { params }: { params: Promise<{ briefId: string }> }): Promise<NextResponse> {
  const { briefId } = await params;
  return runCommandRoute(request, ExtendReservation, { briefId }, (_b, p) => ({ briefId: p['briefId'] }));
}
