/**
 * ADR-0001 week-1 spike: ISR through the R2 incremental cache. Not available in production.
 * The body is generated at build, then regenerated in the background at most every 60 s;
 * `generatedAt` changing across requests (with `x-nextjs-cache`) shows revalidation works.
 */
export const revalidate = 60;

export function GET(): Response {
  if (process.env.ENVIRONMENT === 'production') return new Response('Not found', { status: 404 });
  return Response.json({ ok: true, generatedAt: new Date().toISOString() });
}
