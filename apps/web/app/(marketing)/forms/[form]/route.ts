/**
 * Form endpoint for public forms whose services do not run yet. It reads only the `return`
 * path, discards every other field without logging or storing it (no personal data is kept,
 * `30` §7), and answers 303 to the originating page with `?status=not-open#form`.
 * The return path is validated so the endpoint cannot be used as an open redirect.
 */
import { isFormName, notOpenLocation } from '../../_lib/forms';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ form: string }> },
): Promise<Response> {
  const { form } = await params;
  if (!isFormName(form)) return new Response('Not found', { status: 404 });
  let returnPath: unknown = '/';
  try {
    returnPath = (await request.formData()).get('return');
  } catch {
    // A malformed body still gets the neutral answer.
  }
  return new Response(null, {
    status: 303,
    headers: { location: notOpenLocation(returnPath), 'cache-control': 'no-store' },
  });
}
