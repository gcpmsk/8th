import { clearSession, configured, hasSession, login, renew } from '../_lib/session.js';

function reply(status, cookie) {
  const headers = {'Content-Type':'application/json', 'Cache-Control':'no-store'};
  if (cookie) headers['Set-Cookie'] = cookie;
  return new Response(JSON.stringify({ok:status===200}), {status,headers});
}
export async function onRequestGet({request,env}) {
  if (!configured(env)) return reply(503);
  return await hasSession(request,env) ? reply(200, await renew(env)) : reply(401);
}
export async function onRequestPost({request,env}) {
  if (request.headers.get('Origin') !== new URL(request.url).origin ||
      request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return reply(403);
  const data = await request.json().catch(()=>null);
  if (data?.logout === true) return reply(200, clearSession);
  if (!configured(env)) return reply(503);
  const cookie = await login(env, data?.phone, data?.password);
  return cookie ? reply(200,cookie) : reply(401);
}
