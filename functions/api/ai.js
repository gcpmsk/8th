/* =====================================================================
   SATYAM GOLD — /api/ai   (🤖 CHAT AI → Google AI Studio / Gemini)
   सिर्फ़ login किया हुआ owner. API key server पर ही रहती है:
     1) App में CHAT AI पर 3 बार click → key भरें  (PostgreSQL: sg_ai_cfg)
     2) या Cloudflare secret GEMINI_API_KEY
   key कभी sg_store में नहीं जाती (वह हर device पर sync होता है) और browser को वापस नहीं भेजी जाती.

   GET                              → {hasKey, keyTail, model}
   POST {action:'models', key?}     → इस key पर चलने वाले models
   POST {action:'save', key?, model?} → जाँच कर save
   POST {action:'chat', system, tools, contents} → AI का एक जवाब
   ===================================================================== */
import { Client } from 'pg';
import { hasSession } from '../_lib/session.js';

const API = 'https://generativelanguage.googleapis.com/v1beta/models';
/* AI Studio के Free tier में मुफ़्त text models — सबसे अच्छा ऊपर. Limit ख़त्म हो तो अगला अपने आप. */
export const FREE = ['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.6-flash',
  'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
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
    return await fn(c);
  } finally { try { await c.end(); } catch (_) {} }
}
let cache = null;                       // एक worker में 60 सेकंड — हर संदेश पर database न खुले
async function config(env, fresh) {
  if (!fresh && cache && Date.now() - cache.at < 60000) return cache;
  let row;
  try { row = await withDb(env, async c => (await c.query('SELECT api_key, model FROM sg_ai_cfg WHERE id=1')).rows[0]); }
  catch (e) { if (!env.GEMINI_API_KEY) throw e; }      // database बंद हो तब भी secret वाली key चले
  cache = { key: row?.api_key || env.GEMINI_API_KEY || '', model: row?.model || FREE[0], at: Date.now() };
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
  const list = (r.data.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map(m => ({ id: String(m.name).replace(/^models\//, ''), name: m.displayName || m.name }))
    .filter(m => /^gemini-/.test(m.id) && !/image|tts|audio|live|embedding|transcribe|robotics|computer|omni|banana|decision/.test(m.id))
    .map(m => ({ ...m, free: FREE.includes(m.id) }));
  const rank = m => m.free ? FREE.indexOf(m.id) : 99;
  return { ok: true, list: list.sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id)) };
}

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
  if (r.badKey) return fail('API key सही नहीं है। CHAT AI पर जल्दी-जल्दी 3 बार click करके सही key भरें।', 400, 'key');
  if (r.status === 429) return fail('आज की मुफ़्त limit ख़त्म या बहुत जल्दी-जल्दी संदेश गए। थोड़ी देर बाद दोबारा बोलें।', 429, 'limit');
  return fail('Google AI: ' + r.msg.slice(0, 300), 502, 'google');
}

export async function onRequestGet({ request, env }) {
  if (!await hasSession(request, env)) return fail('Login required', 401);
  try {
    const c = await config(env, true);
    return json({ ok: true, hasKey: !!c.key, keyTail: c.key.slice(-4), model: c.model });
  } catch (e) { return fail('Database: ' + (e?.message || e), 502); }
}

export async function onRequestPost({ request, env }) {
  if (!await hasSession(request, env)) return fail('Login required', 401);
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return fail('JSON required', 415);
  const text = await request.text();
  if (text.length > 600000) return fail('बातचीत बहुत लंबी हो गई — 🧹 से नई शुरू करें।', 413);
  let b; try { b = JSON.parse(text); } catch (_) { return fail('Bad JSON'); }
  try {
    const cfg = await config(env, b.action !== 'chat');
    const key = String(b.key || '').trim() || cfg.key;
    if (!key) return fail('पहले Google AI Studio की API key भरें।', 400, 'nokey');

    if (b.action === 'models') {
      const r = await models(key);
      return r.ok ? json({ ok: true, models: r.list }) : explain(r);
    }
    if (b.action === 'save') {
      const model = String(b.model || cfg.model);
      if (!/^gemini-[\w.-]{1,60}$/.test(model)) return fail('Model सही नहीं है।');
      const r = await models(key);
      if (!r.ok) return explain(r);
      const saved = await withDb(env, async c => {
        await c.query(`INSERT INTO sg_ai_cfg(id,api_key,model) VALUES (1,$1,$2)
          ON CONFLICT (id) DO UPDATE SET api_key=EXCLUDED.api_key, model=EXCLUDED.model, updated_at=now()`, [b.key ? key : (cfg.key === env.GEMINI_API_KEY ? null : cfg.key), model]);
        return true;
      });
      cache = null;
      if (!saved) return fail('DATABASE_URL नहीं है — key save नहीं हुई।', 500);
      const t = await generate({ key, model }, { contents: [{ role: 'user', parts: [{ text: 'सिर्फ़ "ठीक है" लिखो।' }] }] });
      return json({ ok: true, keyTail: key.slice(-4), model, works: t.ok, using: t.model, warn: t.ok ? '' : t.msg });
    }
    if (b.action === 'chat') {
      if (!Array.isArray(b.contents) || !b.contents.length) return fail('contents missing');
      const r = await generate(cfg, b);
      return r.ok ? json({ ok: true, model: r.model, parts: r.parts }) : explain(r);
    }
    return fail('Unknown action');
  } catch (e) { return fail('Server: ' + (e?.message || e), 502); }
}
