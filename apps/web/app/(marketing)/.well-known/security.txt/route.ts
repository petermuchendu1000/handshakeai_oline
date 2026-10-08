/**
 * S-21 `/.well-known/security.txt` (RFC 9116). `Expires` is one year ahead of the request, so
 * the file never goes stale; `Policy` points at the disclosure page on the same host.
 */
export function GET(request: Request): Response {
  const origin = new URL(request.url).origin;
  const expires = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
  expires.setUTCHours(0, 0, 0, 0);
  const body = [
    'Contact: mailto:security@pantheonsai.com',
    `Expires: ${expires.toISOString()}`,
    'Preferred-Languages: en',
    `Policy: ${origin}/security/disclosure`,
    `Canonical: ${origin}/.well-known/security.txt`,
    '',
  ].join('\n');
  return new Response(body, {
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' },
  });
}
