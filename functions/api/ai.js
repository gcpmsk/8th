/* =====================================================================
   SATYAM GOLD — /api/ai   (🔮 AI ball → Google AI Studio / Gemini)
   सिर्फ़ login किया हुआ owner. API key server पर ही रहती है:
     1) App में AI ball पर 3 बार click → key भरें  (PostgreSQL: sg_ai_cfg)
     2) या Cloudflare secret GEMINI_API_KEY
   key कभी sg_store में नहीं जाती (वह हर device पर sync होता है) और browser को वापस नहीं भेजी जाती.

   GET                              → {hasKey, keyTail, model, live}
   POST {action:'models', key?}     → इस key पर चलने वाले models (voice = सीधी आवाज़ वाले)
   POST {action:'save', key?, model?, live?} → जाँच कर save
   POST {action:'live', n}          → n-वें voice model के लिए थोड़ी देर का token (असली key browser में नहीं जाती)
   POST {action:'chat', system, tools, contents} → AI का एक जवाब (live voice न चले तब)
   ===================================================================== */
import { Client } from 'pg';
import { hasSession } from '../_lib/session.js';

const API = 'https://generativelanguage.googleapis.com/v1beta/models';
/* AI Studio के Free tier में मुफ़्त text models — सबसे अच्छा ऊपर. Limit ख़त्म हो तो अगला अपने आप. */
export const FREE = ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.6-flash',
  'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
/* सीधी आवाज़ में बात (Live API) — ये भी Free tier में मुफ़्त */
export const LIVE = ['gemini-live-1', 'gemini-4-live'];
const H = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: H });
const fail = (error, status = 400, code) => json({ ok: false, error, code }, status);

async function withDb(env, fn) {
  const url = env.DATABASE_URL || env.POSTGRES_URL || env.PG_URL;
  if (!url) return null;
  const c = new Client({ connectionString: url, connectionTimeoutMillis: 8000 });
  try {
    await c.connect();
    await c.query('CREATE TABLE IF NOT EXISTS sg_ai_cfg (id INT PRIMARY KEY, api_key TEXT, model TEXT, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())');
    await c.query('ALTER TABLE sg_ai_cfg ADD COLUMN IF NOT EXISTS live_model TEXT');
    return await fn(c);
  } finally { try { await c.end(); } catch (_) {} }
}
let cache = null;                       // एक worker में 60 सेकंड — हर संदेश पर database न खुले
async function config(env, fresh) {
  if (!fresh && cache && Date.now() - cache.at < 60000) return cache;
  let row;
  try { row = await withDb(env, async c => (await c.query('SELECT api_key, model, live_model FROM sg_ai_cfg WHERE id=1')).rows[0]); }
  catch (e) { if (!env.GEMINI_API_KEY) throw e; }      // database बंद हो तब भी secret वाली key चले
  cache = { key: row?.api_key || env.GEMINI_API_KEY || '', model: row?.model || FREE[0], live: row?.live_model || LIVE[0], at: Date.now() };
  return cache;
}

async function google(url, key, body) {
  try {
    const r = await fetch(url, { method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(60000),
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, data, msg: String(data?.error?.message || 'HTTP ' + r.status),
      badKey: r.status === 401 || r.status === 403 || (data?.error?.details || []).some(d => d.reason === 'API_KEY_INVALID') };
  } catch (e) { return { ok: false, status: 504, data: {}, msg: String(e?.message || e) }; }
}
async function models(key) {
  const r = await google(API + '?pageSize=1000', key);
  if (!r.ok) return r;
  const pick = method => (r.data.models || []).filter(m => (m.supportedGenerationMethods || []).includes(method))
    .map(m => ({ id: String(m.name).replace(/^models\//, ''), name: m.displayName || m.name }));
  const voice = pick('bidiGenerateContent').filter(m => /^gemini-.*live/.test(m.id) && !/translate|transcribe|duplex|thinking|preview/.test(m.id))
    .map(m => ({ ...m, free: LIVE.includes(m.id) }));
  const list = pick('generateContent').filter(m => /^gemini-/.test(m.id) && !/image|tts|audio|live|embedding|transcribe|robotics|computer|omni|banana|decision/.test(m.id))
    .map(m => ({ ...m, free: FREE.includes(m.id) }));
  const rank = m => m.free ? FREE.indexOf(m.id) : 99;
  return { ok: true, voice: voice.length ? voice : LIVE.map(id => ({ id, name: id, free: true })), list: list.sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id)) };
}

/* Browser सीधे Google से बात करे, इसलिए उसे असली key की जगह एक बार चलने वाला token */
const token = key => google('https://generativelanguage.googleapis.com/v1beta/auth_tokens', key, { uses: 1,
  newSessionExpireTime: new Date(Date.now() + 5 * 60e3).toISOString(), expireTime: new Date(Date.now() + 30 * 60e3).toISOString() });

/* Gemini हर functionCall के साथ thoughtSignature वापस माँगता है. बीच में model बदले तो पुराने model की
   signature नहीं चलती — Google का बताया हुआ skip मान लगाते हैं. */
export function prepare(contents, model) {
  return contents.map(c => {
    if (c.role !== 'model' || c.m === model) return { role: c.role, parts: c.parts };
    let first = true;
    return { role: 'model', parts: c.parts.map(({ thoughtSignature, ...p }) => {
      if (!p.functionCall || !first) return p;
      first = false;
      return { ...p, thoughtSignature: 'skip_thought_signature_validator' };
    }) };
  });
}
async function generate(cfg, { system, tools, contents }) {
  const order = [cfg.model, ...FREE.filter(m => m !== cfg.model)].slice(0, 5);
  let last;
  for (const model of order) {
    const body = { contents: prepare(contents, model), generationConfig: { thinkingConfig: { thinkingLevel: 'low' } } };
    if (system) body.systemInstruction = { parts: [{ text: system }] };
    if (tools?.length) body.tools = [{ functionDeclarations: tools }];
    let r = await google(`${API}/${encodeURIComponent(model)}:generateContent`, cfg.key, body);
    if (r.status === 400 && /thinking/i.test(r.msg)) {
      delete body.generationConfig;
      r = await google(`${API}/${encodeURIComponent(model)}:generateContent`, cfg.key, body);
    }
    if (r.ok) {
      const cand = r.data.candidates?.[0], parts = (cand?.content?.parts || []).filter(p => !p.thought);
      if (parts.some(p => p.functionCall || p.text)) return { ok: true, model, parts };
      last = { status: 502, msg: 'AI ने खाली जवाब दिया (' + (cand?.finishReason || r.data.promptFeedback?.blockReason || '—') + ')' };
      continue;
    }
    last = r;
    if (r.badKey || ![404, 429, 500, 502, 503, 504].includes(r.status)) break;
  }
  return { ok: false, ...last };
}
function explain(r) {
  if (r.badKey) return fail('API key सही नहीं है। AI ball पर जल्दी-जल्दी 3 बार click करके सही key भरें।', 400, 'key');
  if (r.status === 429) return fail('आज की मुफ़्त limit ख़त्म या बहुत जल्दी-जल्दी संदेश गए। थोड़ी देर बाद दोबारा बोलें।', 429, 'limit');
  return fail('Google AI: ' + r.msg.slice(0, 300), 502, 'google');
}

export async function onRequestGet({ request, env }) {
  if (!await hasSession(request, env)) return fail('Login required', 401);
  try {
    const c = await config(env, true);
    return json({ ok: true, hasKey: !!c.key, keyTail: c.key.slice(-4), model: c.model, live: c.live });
  } catch (e) { return fail('Database: ' + (e?.message || e), 502); }
}

export async function onRequestPost({ request, env }) {
  if (!await hasSession(request, env)) return fail('Login required', 401);
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return fail('JSON required', 415);
  const text = await request.text();
  if (text.length > 600000) return fail('बातचीत बहुत लंबी हो गई। ball दबाकर दोबारा शुरू करें।', 413);
  let b; try { b = JSON.parse(text); } catch (_) { return fail('Bad JSON'); }
  try {
    const cfg = await config(env, b.action !== 'chat');
    const key = String(b.key || '').trim() || cfg.key;
    if (!key) return fail('पहले Google AI Studio की API key भरें।', 400, 'nokey');

    if (b.action === 'models') {
      const r = await models(key);
      return r.ok ? json({ ok: true, models: r.list, voice: r.voice }) : explain(r);
    }
    if (b.action === 'save') {
      const model = String(b.model || cfg.model), live = String(b.live || cfg.live);
      if (![model, live].every(m => /^gemini-[\w.-]{1,60}$/.test(m))) return fail('Model सही नहीं है।');
      const r = await models(key);
      if (!r.ok) return explain(r);
      const saved = await withDb(env, async c => {
        await c.query(`INSERT INTO sg_ai_cfg(id,api_key,model,live_model) VALUES (1,$1,$2,$3)
          ON CONFLICT (id) DO UPDATE SET api_key=EXCLUDED.api_key, model=EXCLUDED.model, live_model=EXCLUDED.live_model, updated_at=now()`, [b.key ? key : (cfg.key === env.GEMINI_API_KEY ? null : cfg.key), model, live]);
        return true;
      });
      cache = null;
      if (!saved) return fail('DATABASE_URL नहीं है — key save नहीं हुई।', 500);
      const voice = await token(key);
      const t = await generate({ key, model }, { contents: [{ role: 'user', parts: [{ text: 'सिर्फ़ "ठीक है" लिखो।' }] }] });
      return json({ ok: true, keyTail: key.slice(-4), model, live, works: t.ok, voice: voice.ok, using: t.model, warn: t.ok ? '' : t.msg });
    }
    if (b.action === 'live') {
      const order = [...new Set([cfg.live, ...LIVE])], model = order[b.n | 0];
      if (!model) return fail('Voice model नहीं मिला।');
      const r = await token(key);
      return r.ok && r.data.name ? json({ ok: true, token: r.data.name, model, of: order.length }) : explain(r);
    }
    if (b.action === 'chat') {
      if (!Array.isArray(b.contents) || !b.contents.length) return fail('contents missing');
      const r = await generate(cfg, b);
      return r.ok ? json({ ok: true, model: r.model, parts: r.parts }) : explain(r);
    }
    return fail('Unknown action');
  } catch (e) { return fail('Server: ' + (e?.message || e), 502); }
}
