// AI ball: /api/ai (login, key, voice token, fallback) और browser के सुरक्षा नियम. Google को कोई असली call नहीं जाती.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { PGlite } from '@electric-sql/pglite';
import { JSDOM, VirtualConsole } from 'jsdom';

const db = new PGlite();
class Client { async connect() {} async end() {} query(q, p) { return db.query(q, p); } }
let google = () => ({}), sent = [];
const context = vm.createContext({ Response, Request, URL, console, crypto: webcrypto, TextEncoder, AbortSignal,
  fetch: async (url, init) => { const model = /models\/([^:?]+):/.exec(url)?.[1]; const body = init.body && JSON.parse(init.body);
    sent.push({ model, body, key: init.headers['x-goog-api-key'], url }); const [status, data] = google(model, body, init.headers['x-goog-api-key']); return Response.json(data, { status }); } });
const cache = new Map();
async function load(rel) {
  const url = new URL(rel, import.meta.url);
  if (cache.has(url.href)) return cache.get(url.href);
  const m = new vm.SourceTextModule(fs.readFileSync(url, 'utf8'), { context, identifier: url.href });
  cache.set(url.href, m);
  await m.link(s => s === 'pg' ? new vm.SyntheticModule(['Client'], function () { this.setExport('Client', Client); }, { context }) : load(new URL(s, url).href));
  return m;
}
const ai = await load('./functions/api/ai.js'); await ai.evaluate();
const { login } = (await load('./functions/_lib/session.js')).namespace;
const env = { APP_LOGIN_PHONE: 'fixture', APP_LOGIN_PASSWORD: 'test-only', APP_SESSION_SECRET: 'x'.repeat(32), DATABASE_URL: 'x' };
const cookie = (await login(env, 'fixture', 'test-only')).split(';')[0];
async function call(body, headers = { Cookie: cookie }) {
  const req = new Request('https://x.test/api/ai', { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
  const r = await ai.namespace[body ? 'onRequestPost' : 'onRequestGet']({ request: req, env });
  return { status: r.status, body: await r.json() };
}
const ok = parts => [200, { candidates: [{ content: { parts } }] }];
const hi = [{ role: 'user', parts: [{ text: 'नमस्ते' }] }];

await test('बिना login या दूसरी site से AI नहीं चलता; बिना key साफ़ संदेश', async () => {
  assert.equal((await call(null, {})).status, 401);
  assert.equal((await call({ action: 'chat', contents: hi }, { Cookie: cookie, Origin: 'https://evil.test' })).status, 401);
  assert.equal((await call({ action: 'chat', contents: hi })).body.code, 'nokey');
  assert.equal(sent.length, 0);
});

await test('key जाँच कर save होती है, sg_store से अलग रहती है और वापस नहीं भेजी जाती', async () => {
  const list = { models: ['gemini-4-carbon', 'gemini-helium', 'gemini-3.8-flash-tts'].map(n => ({ name: 'models/' + n, supportedGenerationMethods: ['generateContent'] })) };
  google = (m, b, key) => key !== 'good-key-1234' ? [400, { error: { message: 'API key not valid.', details: [{ reason: 'API_KEY_INVALID' }] } }] : m ? ok([{ text: 'ठीक है' }]) : [200, list];
  assert.equal((await call({ action: 'save', key: 'wrong' })).body.code, 'key');
  assert.equal((await call({ action: 'models', key: 'good-key-1234' })).body.models.map(m => m.id).join(), 'gemini-helium,gemini-4-carbon');
  const saved = await call({ action: 'save', key: 'good-key-1234' });
  assert.equal(saved.body.works, true); assert.equal(saved.body.model, 'gemini-helium');
  const got = await call(); assert.equal(got.body.keyTail, '1234'); assert.doesNotMatch(JSON.stringify([saved.body, got.body]), /good-key/);
  assert.ok(sent.every(s => !s.url.includes('good-key')));
});

await test('मुफ़्त limit ख़त्म हो तो अगला model; पुराने model की signature नहीं भेजी जाती', async () => {
  sent = [];
  google = m => m === 'gemini-helium' ? [429, { error: { message: 'quota' } }] : ok([{ text: 'सोच', thought: true }, { text: 'हो गया' }]);
  const fc = { functionCall: { name: 'x', args: {}, id: '1' }, thoughtSignature: 'S' };
  const r = await call({ action: 'chat', contents: [...hi, { role: 'model', m: 'gemini-helium', parts: [fc, { functionCall: { name: 'y', args: {} } }] }, { role: 'user', parts: [{ functionResponse: { name: 'x', id: '1', response: {} } }] }] });
  assert.equal(r.body.model, 'gemini-4-hydrogen'); assert.equal(r.body.parts.map(p => p.text).join(), 'हो गया');
  assert.equal(sent[0].body.contents[1].parts[0].thoughtSignature, 'S');
  assert.equal(sent[1].body.contents[1].parts[0].thoughtSignature, 'skip_thought_signature_validator');
  assert.equal(sent[1].body.contents[1].parts[1].thoughtSignature, undefined); assert.equal(sent[1].body.contents[1].m, undefined);
  google = () => [429, { error: { message: 'quota' } }];
  assert.equal((await call({ action: 'chat', contents: hi })).body.code, 'limit');
});

await test('voice के लिए browser को थोड़ी देर का token मिलता है, असली key नहीं', async () => {
  sent = [];
  google = () => [200, { name: 'auth_tokens/abc' }];
  assert.equal((await call({ action: 'live', n: 0 }, {})).status, 401); assert.equal(sent.length, 0);
  const r = await call({ action: 'live', n: 0 });
  assert.deepEqual([r.body.token, r.body.model], ['auth_tokens/abc', 'gemini-live-1']); assert.doesNotMatch(JSON.stringify(r.body), /good-key/);
  assert.equal(sent[0].body.uses, 1); assert.ok(new Date(sent[0].body.expireTime) - Date.now() <= 30 * 60e3);
  assert.equal((await call({ action: 'live', n: 1 })).body.model, 'gemini-4-live'); assert.equal((await call({ action: 'live', n: 2 })).status, 400);
  google = () => [429, { error: { message: 'quota' } }]; assert.equal((await call({ action: 'live', n: 0 })).body.code, 'limit');
});

const today = new Date().toLocaleDateString('en-GB').replaceAll('/', '-'), nbKey = 'sg_nb_' + today;
async function app(t) {
  const read = f => fs.readFileSync(new URL('dist/' + f, import.meta.url), 'utf8'), errors = [];
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(e.message));
  const dom = new JSDOM(read('index.html'), { url: 'https://fixture.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc }), w = dom.window;
  t.after(() => { w.close(); assert.deepEqual(errors, []); });
  w.scrollTo = () => {}; w.__aiFast = true;
  const snap = { ok: true, rows: [{ key: nbKey, value: { opening: 0, maal: [{ serial: 1, kind: 'rst', name: 'Ram', pic: 5, rate: 20 }] }, updated_at: 1 }] };
  w.XMLHttpRequest = class { open() {} setRequestHeader() {} send() { this.status = 200; this.responseText = JSON.stringify(snap); } };
  w.fetch = async () => Response.json({ ok: true, rows: snap.rows });
  const add = w.document.body.appendChild.bind(w.document.body);
  w.document.body.appendChild = el => { if (el.tagName !== 'SCRIPT') return add(el); vm.runInContext(read(el.getAttribute('src')), dom.getInternalVMContext()); el.onload(); return el; };
  vm.runInContext(read(w.document.querySelector('body > script[src]').getAttribute('src')), dom.getInternalVMContext());
  await wait(50);
  return { w, q: s => w.document.querySelector(s), nb: () => JSON.parse(w.localStorage.getItem(nbKey)), perm: p => w.localStorage.setItem('sg_ai_perm', JSON.stringify(p)) };
}

await test('AI अपने आप save नहीं कर सकता: Permission और user की हाँ — दोनों ज़रूरी', async t => {
  const { w, q, nb, perm } = await app(t), A = w.sgAI;
  A.turn();
  assert.deepEqual([...(await A.run('jama_entry', { name: 'Sita', amount: 500 })).ask_user], ['cash या online']);
  const full = { name: 'Sita', address: 'Mansi', amount: 500, mode: 'online', done: true };
  assert.equal((await A.run('jama_entry', full)).status, 'ready'); assert.equal(q('#ai-ring').hidden, false);
  A.turn(); assert.equal((await A.run('final_submit')).status, 'permission_off'); assert.equal(nb().jama?.length || 0, 0);
  perm({ jama: true });
  await A.run('jama_entry', full); assert.equal((await A.run('final_submit')).status, 'confirm_first'); assert.equal(nb().jama?.length || 0, 0);
  A.turn(); assert.equal((await A.run('final_submit')).status, 'done');
  assert.equal(nb().jama.length, 1); assert.equal(nb().jama[0].online, 500);
  assert.equal(q('#ai-ring').hidden, true);
  assert.match((await A.run('final_submit')).error, /तैयार form नहीं/);          // दोबारा save नहीं
});

await test('गलत entry 4 click से कटती है; password box AI को न दिखता है, न भरता है', async t => {
  const { w, q, nb, perm } = await app(t), A = w.sgAI;
  A.turn(); perm({ cut: true });
  assert.match((await A.run('mark_entry', { section: 'maal', index: 0, purpose: 'cut' })).how, /4 बार/);
  A.turn(); assert.equal((await A.run('final_submit')).status, 'done'); assert.equal(nb().maal[0].cut, true);
  w.askPassword(() => {}); const seen = await A.run('read_screen');
  assert.ok(q('#live-popup input[type=password]')); assert.ok(!seen.controls.some(c => 'value' in c));
});

await test('"नहीं / सही नहीं / गलत है" हाँ नहीं है; "और कुछ नहीं, कर दो" हाँ है', async t => {
  const { w, nb, perm } = await app(t), A = w.sgAI, full = { name: 'Sita', address: 'Mansi', amount: 500, mode: 'cash', done: true };
  perm({ jama: true }); await A.run('jama_entry', full);
  for (const no of ['नहीं', 'यह सही नहीं है', 'मत करो', 'nahi abhi mat karo', 'रुको ठीक से देखता हूँ', 'रकम गलत है, ठीक करो', 'मौसम कैसा है']) {
    A.turn(no); assert.equal((await A.run('final_submit')).status, 'confirm_first', no);
  }
  assert.equal(nb().jama?.length || 0, 0);
  A.turn('और कुछ नहीं, ठीक है कर दो'); assert.equal((await A.run('final_submit')).status, 'done'); assert.equal(nb().jama.length, 1);
});

await test('chat window नहीं, सिर्फ़ ball; बिना mic वाले browser में साफ़ संदेश और ball बंद', async t => {
  const { q, w } = await app(t);
  assert.ok(q('#ai-ball')); assert.equal(q('#ai textarea'), null); assert.equal(q('#chat-ai-btn'), null);
  q('#ai-ball').click(); await wait(500);
  assert.equal(w.sgAI.voice.on, false); assert.match(q('#ai-cap').textContent, /Chrome/);
  for (let i = 0; i < 3; i++) q('#ai-ball').click();
  await wait(50); assert.ok(q('#ai-set-key')); assert.equal(q('#ai-sheet').hidden, false);
});
