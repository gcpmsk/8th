// Single-owner ledger session. Credentials never enter sg_store or the browser bundle.
const encoder = new TextEncoder();
const cookie = '__Host-sg_session';
const ttl = 400 * 24 * 60 * 60;   // browsers cap cookies near 400 days; renewed on every app open
const flags = '; Path=/; HttpOnly; Secure; SameSite=Lax';
export const clearSession = `${cookie}=; Max-Age=0${flags}`;

export function configured(env) {
  return !!(env.APP_LOGIN_PHONE && env.APP_LOGIN_PASSWORD && env.APP_SESSION_SECRET?.length >= 32);
}
function signingKey(env) {
  return crypto.subtle.importKey('raw', encoder.encode(env.APP_SESSION_SECRET),
    {name:'HMAC',hash:'SHA-256'}, false, ['sign','verify']);
}
function message(env, expires) {
  // Rotating any login secret invalidates existing sessions.
  return encoder.encode(JSON.stringify(['ledger', expires, env.APP_LOGIN_PHONE, env.APP_LOGIN_PASSWORD]));
}
export async function login(env, phone, password) {
  if (!configured(env) || typeof phone !== 'string' || typeof password !== 'string') return null;
  const key = await signingKey(env);
  const proof = await crypto.subtle.sign('HMAC', key, encoder.encode(JSON.stringify(['login',phone.trim(),password])));
  const expected = encoder.encode(JSON.stringify(['login',env.APP_LOGIN_PHONE,env.APP_LOGIN_PASSWORD]));
  if (!await crypto.subtle.verify('HMAC', key, proof, expected)) return null;
  return issue(env, key);
}
async function issue(env, key) {
  const expires = String(Date.now() + ttl * 1000);
  const signature = await crypto.subtle.sign('HMAC', key, message(env,expires));
  const hex = Array.from(new Uint8Array(signature), n=>n.toString(16).padStart(2,'0')).join('');
  return `${cookie}=${expires}.${hex}; Max-Age=${ttl}${flags}`;
}
// Sliding session: only call after hasSession() succeeded.
export async function renew(env) { return issue(env, await signingKey(env)); }
export async function hasSession(request, env) {
  if (!configured(env)) return false;
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return false;
  const value = (request.headers.get('Cookie') || '').split(/;\s*/).find(s=>s.startsWith(cookie+'='));
  const match = value?.slice(cookie.length+1).match(/^(\d{13})\.([a-f0-9]{64})$/);
  if (!match || +match[1] <= Date.now()) return false;
  const bytes = Uint8Array.from(match[2].match(/../g), h=>parseInt(h,16));
  return crypto.subtle.verify('HMAC', await signingKey(env), bytes, message(env,match[1]));
}
