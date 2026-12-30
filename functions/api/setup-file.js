/* =====================================================================
   SATYAM GOLD — /api/setup-file?f=<name>
   Call Wala → ⚙️ Settings → ⬇️ Download: Dograh agent files, n8n workflow, SQL, Setup Guide.
   Login (session cookie) ज़रूरी. Files में कोई secret नहीं — hook key / Dograh URL browser में भरते हैं.
   ===================================================================== */
import { hasSession } from '../_lib/session.js';
import { SETUP_FILES } from '../_lib/setup-files.js';

export async function onRequestGet({ request, env }) {
  if (!await hasSession(request, env)) return new Response('Login required', { status: 401 });
  const f = new URL(request.url).searchParams.get('f') || '';
  if (!Object.hasOwn(SETUP_FILES, f)) return new Response('Not found', { status: 404 });
  return new Response(SETUP_FILES[f], { headers: {
    'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store',
    'Content-Disposition': 'attachment; filename="' + f.split('/').pop() + '"' } });
}
