/**
 * `/__surface` (33 §4.2): outside production, a Workers preview URL carries one host, so this
 * chooser sets the `pa_surface` cookie that the middleware maps to a shell. The middleware
 * returns 404 for this path in production; the handler checks again. Works with JavaScript off.
 */
import { t, type MessageKey } from '@/i18n/messages';
import { getServerEnv } from '@/server/env';
import { SURFACES, SURFACE_CHOOSER_PATH, SURFACE_COOKIE, isSurface } from '@/server/surface';

export const dynamic = 'force-dynamic';

const LABEL: Record<(typeof SURFACES)[number], MessageKey> = {
  marketing: 'component.surfaceChooser.marketing',
  app: 'component.surfaceChooser.app',
  labs: 'component.surfaceChooser.labs',
  ops: 'component.surfaceChooser.ops',
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function GET(request: Request): Response {
  const env = getServerEnv();
  if (env.ENVIRONMENT === 'production') return new Response('Not found', { status: 404 });

  const url = new URL(request.url);
  const chosen = url.searchParams.get('surface');
  if (isSurface(chosen)) {
    const secure = url.protocol === 'https:' ? '; Secure' : '';
    return new Response(null, {
      status: 303,
      headers: {
        location: '/',
        'set-cookie': `${SURFACE_COOKIE}=${chosen}; Path=/; HttpOnly; SameSite=Lax${secure}`,
        'cache-control': 'no-store',
      },
    });
  }

  const title = escapeHtml(t('component.surfaceChooser.title'));
  const items = SURFACES.map(
    (s) => `<li><a href="${SURFACE_CHOOSER_PATH}?surface=${s}">${escapeHtml(t(LABEL[s]))}</a></li>`,
  ).join('');
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head><body><main><h1>${title}</h1><ul>${items}</ul></main></body></html>`;
  return new Response(html, {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  });
}
