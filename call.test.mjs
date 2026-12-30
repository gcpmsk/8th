// Call Wala + Emergency Wala — PostgreSQL logic test (in-memory PGlite; production DB / Dograh को नहीं छूता)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
await db.exec(await readFile(new URL('./call-schema.sql', import.meta.url), 'utf8'));
await db.exec(await readFile(new URL('./call-schema.sql', import.meta.url), 'utf8'));   // दोबारा चलाना सुरक्षित
const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const put = (key, v) => db.query(`INSERT INTO sg_store(key,value) VALUES($1,$2::jsonb) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value`, [key, JSON.stringify({ v })]);
const api = async p => (await one('SELECT cw_api($1::jsonb) AS o', [JSON.stringify(p)])).o;
const tick = async () => (await one('SELECT cw_tick() AS o')).o;
const today = (await one('SELECT cw_today() AS d')).d;

await put('sg_call_cfg', { hours: { from: '00:00', to: '23:59' }, retry: { max: 2, gap: 30 }, hookKey: 'K1',
  dograh: { base: 'https://d.example', tel: '7', fmt: '+91', agents: { out: { uuid: 'U-OUT', id: '9' }, alert: { uuid: 'U-AL', id: '12' } } },
  inactive: { on: true, days: 3, basis: 'order', time: '00:00', area: { MNS: { days: 0 } }, cust: {} } });
await put('sg_rates', { master: { gold: 1500, a10: 340, wheat: 2600 }, areaAdj: { KKG: { gold: -20 } }, cust: { 'RAM STORE': { gold: 30 } } });
await put('sg_call_cust', {
  'RAM STORE': { name: 'Ram Store', address: 'Khagaria', area: 'KKG', call: '9000000001', wa: '9000000002', type: 'deb', due: 12500, bills: 3, oldest: 12, last: '2026-01-01' },
  'SHYAM KIRANA': { name: 'Shyam Kirana', address: 'Khagaria', area: 'KKG', call: '9000000003', wa: '9000000003', type: 'deb', due: 0, last: '2026-01-01' },
  'MOHAN TRADERS': { name: 'Mohan Traders', address: 'Manshi', area: 'MNS', call: '9000000004', wa: '9000000004', type: 'deb', due: 0, last: '2026-01-01' },
  'KISAN JI': { name: 'Kisan Ji', address: 'Gogri', area: 'GG', call: '9000000005', wa: '9000000005', type: 'cred', wheat: true, due: 0 } });
await put('sg_ord_' + today, [{ id: 'x1', no: '07', name: 'Shyam Kirana', address: 'Khagaria', items: [{ name: 'Atta Gold', qty: 2 }] }]);

test('area dialer: Smart Order-Skip + one call at a time + credit guard context', async () => {
  const r = await api({ action: 'enqueue', kind: 'area', agent: 'out', items: [
    { key: 'RAM STORE', name: 'Ram Store', address: 'Khagaria', area: 'KKG', phone: '9000000001' },
    { key: 'SHYAM KIRANA', name: 'Shyam Kirana', address: 'Khagaria', area: 'KKG', phone: '9000000003' },
    { key: 'X', name: 'Bad', phone: '12345' }] });
  assert.deepEqual([r.added, r.skipped, r.bad], [1, 1, 1]);
  const j = await tick();
  assert.equal(j.action, 'dial');
  assert.equal(j.url, 'https://d.example/api/v1/public/agent/workflow/U-OUT');
  assert.equal(j.body.phone_number, '+919000000001');
  assert.equal(j.body.telephony_configuration_id, 7);
  const c = j.body.initial_context;
  assert.equal(c.customer_name, 'Ram Store'); assert.equal(c.ptype, 'customer');
  assert.match(c.due_text, /12500 रुपये पुराना बकाया/);
  assert.match(c.rate_card, /Atta Gold — 1450 रुपये/);          // 1500 − 20 (area) − 30 (special)
  assert.equal((await tick()).action, 'none');                  // line busy → दूसरी call नहीं
  await db.query(`SELECT cw_after($1,'dial',$2::jsonb)`, [j.id, JSON.stringify({ statusCode: 200, body: { status: 'initiated', workflow_run_id: 501 } })]);
  await db.query(`UPDATE cw_queue SET dialed_at = now() - interval '1 minute' WHERE id=$1`, [j.id]);
  const k = await tick();
  assert.equal(k.action, 'check'); assert.equal(k.url, 'https://d.example/api/v1/workflow/9/runs/501');
});

test('call result webhook: log + order in Order Book + rate inquiry + callback; idempotent', async () => {
  const q = await one(`SELECT id FROM cw_queue WHERE status='dialing'`);
  const body = { type: 'result', run_id: '501', queue_id: String(q.id), disposition: 'user_hangup', duration: '74', recording: 'https://d.example/rec/501.wav',
    summary: 'Ram ji ne 5 bora Atta Gold order diya, rate kam karne ko kaha.', order_items: 'Atta Gold=5 बोरा; Atta 10kg = 12 थैला',
    rate_item: 'Atta Gold', rate_wanted: '1400', rate_talk: 'Gold ka rate 1400 kar dijiye', callback_minutes: '120', customer_type: '{{gathered_context.customer_type}}' };
  const bad = (await one('SELECT cw_hook($1::jsonb) AS o', [JSON.stringify({ q: { k: 'wrong' }, b: body })])).o;
  assert.equal(bad.ok, false);
  for (let i = 0; i < 2; i++) {   // Dograh retry → दो बार आए तब भी एक ही order
    const o = (await one('SELECT cw_hook($1::jsonb) AS o', [JSON.stringify({ q: { k: 'K1' }, b: body })])).o;
    assert.equal(o.ok, true);
  }
  const ord = (await one(`SELECT value->'v' AS v FROM sg_store WHERE key=$1`, ['sg_ord_' + today])).v;
  assert.equal(ord.length, 2);
  assert.equal(ord[1].src, 'call'); assert.equal(ord[1].no, '08'); assert.equal(ord[1].name, 'Ram Store');
  assert.deepEqual(ord[1].items.map(i => [i.name, i.qty, i.rate]), [['Atta Gold', 5, '1450'], ['Atta 10kg', 12, '']]);
  assert.equal((await one(`SELECT status FROM cw_queue WHERE id=$1`, [q.id])).status, 'done');
  const h = await api({ view: 'calls', q: 'ram' });
  assert.equal(h.calls.length, 1); assert.equal(h.calls[0].order_no, '08'); assert.equal(h.calls[0].recording, 'https://d.example/rec/501.wav');
  const rt = await api({ view: 'rate' });
  assert.equal(rt.rows.length, 1); assert.equal(rt.rows[0].kind, 'nego'); assert.equal(Number(rt.rows[0].cur_rate), 1450); assert.equal(Number(rt.rows[0].want_rate), 1400);
  const cb = await one(`SELECT count(*)::int AS n FROM cw_queue WHERE kind='callback' AND status='queued' AND scheduled_at > now() + interval '100 minutes'`);
  assert.equal(cb.n, 1);
});

test('busy / no-answer → 2 auto-retry फिर noanswer; Cancel All रोक देता है', async () => {
  await api({ action: 'enqueue', kind: 'manual', agent: 'out', reason: 'पेमेंट याद दिलाना', items: [{ name: 'Naya', phone: '9000000009' }] });
  for (let t = 1; t <= 3; t++) {
    const j = await tick(); assert.equal(j.action, 'dial'); assert.equal(j.body.initial_context.reason, 'पेमेंट याद दिलाना');
    await db.query(`SELECT cw_after($1,'dial',$2::jsonb)`, [j.id, JSON.stringify({ statusCode: 200, body: { workflow_run_id: 600 + t } })]);
    await db.query(`SELECT cw_after($1,'check',$2::jsonb)`, [j.id, JSON.stringify({ statusCode: 200, body: { is_completed: true, gathered_context: { call_disposition: 'no_answer' } } })]);
    const s = await one(`SELECT status, tries FROM cw_queue WHERE id=$1`, [j.id]);
    assert.equal(s.status, t < 3 ? 'queued' : 'noanswer'); assert.equal(s.tries, t);
    await db.query(`UPDATE cw_queue SET scheduled_at = now() WHERE id=$1 AND status='queued'`, [j.id]);
  }
  await api({ action: 'enqueue', kind: 'manual', items: [{ name: 'A', phone: '9000000010' }], at: '2099-01-01T10:00' });
  const c = await api({ action: 'cancel_all' });
  assert.ok(c.cancelled >= 2);                                   // schedule + callback दोनों रुके
  assert.equal((await tick()).why, 'stop');
  assert.equal((await api({ view: 'dash' })).stop, true);
  await api({ action: 'resume' });
});

test('3-day inactive: master / area-wise off; incoming call context (supplier wheat rate, new caller dealer list)', async () => {
  await db.query(`DELETE FROM cw_queue`);
  const r = await api({ action: 'inactive_now' });
  // Ram (order आज call से आया → skip), Shyam (आज order) skip, Mohan का area MNS = 0 दिन (बंद)
  assert.equal(r.added, 0);
  await db.query(`DELETE FROM sg_store WHERE key=$1`, ['sg_ord_' + today]);
  await db.query(`UPDATE cw_calls SET order_no = NULL`);
  assert.equal((await api({ action: 'inactive_now' })).added, 2);
  const sup = (await one('SELECT cw_hook($1::jsonb) AS o', [JSON.stringify({ q: { k: 'K1' }, b: { event: 'call_inbound', call_inbound: { from_number: '+919000000005' } } })])).o;
  assert.equal(sup.call_inbound.initial_context.ptype, 'supplier');
  assert.match(sup.initial_context.wheat_text, /2600 रुपये/);
  const nw = (await one('SELECT cw_hook($1::jsonb) AS o', [JSON.stringify({ q: { k: 'K1' }, b: { event: 'call_inbound', call_inbound: { from_number: '+918888888888' } } })])).o;
  assert.equal(nw.initial_context.ptype, 'new'); assert.match(nw.initial_context.dealer_list, /KKG: .*Ram Store/);
});

test('Emergency Wala: 700g बोरा कटौती, रसीद से auto-deduction, low-stock alert दोनों owner को', async () => {
  await db.query(`DELETE FROM cw_queue`);
  await put('sg_em_cfg', { from: '01-01-2026', owners: ['9111111111', '9222222222'], mats: [{ k: 'wheat', n: 'गेहूँ', unit: 'kg', limit: 200 }] });
  await put('sg_em_in', [{ id: 'a', date: today, mat: 'wheat', bags: 100, gross: 5000, net: 4930 }, { id: 'b', date: today, mat: 'wheat', net: 999, cut: true }]);
  await put('sg_nb_' + today, { maal: [{ kind: 'rst', name: 'Kisan', pic: 300, nett: 15210 }, { kind: 'simple', name: 'x', amount: 5 }] });   // 15210 − 0.7×300 = 15000
  let s = await api({ view: 'stock' });
  assert.equal(Number(s.mats[0].bal), 19930); assert.equal(s.mats[0].low, false);
  await put('sg_arcpt_' + today, [{ no: '1', name: 'Ram Store', items: [{ name: 'Atta Gold', qty: '190' }, { name: 'Atta 10kg', qty: '50' }, { name: 'Maida', qty: 1 }] },
    { no: '2', name: 'Z', cancelled: true, items: [{ name: 'Atta Gold', qty: '100' }] }]);
  s = await api({ view: 'stock' });
  assert.equal(Number(s.mats[0].out), 10000); assert.equal(Number(s.mats[0].bal), 9930); assert.equal(Number(s.mats[0].bora), 198.6);
  assert.equal(s.mats[0].low, true); assert.equal(s.rc.n, 1); assert.deepEqual(s.unmapped, ['Maida']);
  const j = await tick();
  assert.equal(j.wa.length, 2); assert.equal(j.wa[0].to, '919111111111'); assert.match(j.wa[0].text.body, /198\.6 बोरा/);
  assert.equal(j.action, 'dial'); assert.equal(j.url, 'https://d.example/api/v1/public/agent/workflow/U-AL');
  assert.match(j.body.initial_context.alert_text, /1 रसीद कटी/);
  await db.query(`UPDATE cw_queue SET status='done' WHERE status='dialing'`);
  assert.equal((await tick()).wa.length, 0);                    // वही alert दोबारा नहीं (24 घंटे)
});

test('"कल शाम 4 बजे कॉल करना" → callback_clock/day से Schedule; "दोबारा कॉल मत करना" → DND', async () => {
  await db.query(`DELETE FROM cw_queue`);
  const o = (await one('SELECT cw_finish($1::jsonb) AS o', [JSON.stringify({ run_id: '900', phone: '9000000003', direction: 'outbound', disposition: 'user_hangup', duration: '20',
    summary: 'Kal sham 4 baje call karne ko kaha', callback_clock: '16:00', callback_day: '1', dnd: 'false' })])).o;
  assert.equal(o.ok, true);
  const q = await one(`SELECT to_char(scheduled_at AT TIME ZONE 'Asia/Kolkata','HH24:MI') AS t, (scheduled_at AT TIME ZONE 'Asia/Kolkata')::date - (now() AT TIME ZONE 'Asia/Kolkata')::date AS d, name FROM cw_queue WHERE kind='callback'`);
  assert.equal(q.t, '16:00'); assert.equal(q.d, 1); assert.equal(q.name, 'Shyam Kirana');
  await db.query('SELECT cw_finish($1::jsonb)', [JSON.stringify({ run_id: '901', phone: '9000000004', direction: 'outbound', duration: '9', summary: 'Mana kiya', dnd: 'true' })]);
  assert.equal((await api({ view: 'dash' })).dnd.length, 1);
  const r = await api({ action: 'enqueue', kind: 'area', items: [{ key: 'MOHAN TRADERS', name: 'Mohan Traders', phone: '9000000004' }] });
  assert.deepEqual([r.added, r.skipped], [0, 1]);
});

// ---------- Dograh agent files: कॉल हमेशा कटनी चाहिए (End Call तक रास्ता) ----------
test('Dograh agent files: valid graph, every agent reaches End Call, hook placeholders present', async () => {
  const files = ['1-outgoing-customer', '2-incoming-all', '3-new-customer-lead', '4-wheat-supplier', '5-owner-stock-alert'];
  for (const f of files) {
    const d = JSON.parse(await readFile(new URL(`./dograh/${f}.json`, import.meta.url), 'utf8'));
    const w = d.workflow_definition, ids = new Set(w.nodes.map(n => n.id));
    assert.equal(ids.size, w.nodes.length, f + ': node id दोहराई');
    assert.equal(w.nodes.filter(n => n.type === 'startCall').length, 1, f + ': एक ही Start Call');
    for (const e of w.edges) { assert.ok(ids.has(e.source) && ids.has(e.target), f + ': edge टूटी'); }
    const ends = new Set(w.nodes.filter(n => n.type === 'endCall').map(n => n.id));
    assert.ok(ends.size >= 1, f + ': End Call node नहीं');
    // हर agent/start node से कम से कम एक edge सीधे End Call पर
    for (const n of w.nodes.filter(n => n.type === 'agentNode' || n.type === 'startCall')) {
      const toEnd = w.edges.filter(e => e.source === n.id && ends.has(e.target));
      assert.ok(toEnd.length >= 1, `${f}: "${n.data.name}" से End Call का रास्ता नहीं`);
      for (const e of toEnd) assert.match(e.data.condition, /AS SOON AS|as soon as|Do not keep|silent|goodbye|refuses/, f + ': End edge की शर्त ढीली');
    }
    for (const n of w.nodes.filter(n => n.type === 'endCall')) assert.match(n.data.prompt, /कॉल अपने-आप कट/, f + ': End prompt');
    const g = w.nodes.find(n => n.type === 'globalNode');
    assert.match(g.data.prompt, /कॉल ख़त्म करने का नियम/, f + ': Global में अंत का नियम');
    const wh = w.nodes.find(n => n.type === 'webhook');
    assert.ok(wh && wh.data.endpoint_url.includes('REPLACE_HOOK_KEY'), f + ': webhook URL placeholder');
    assert.ok(/ v4$/.test(d.name), f + ': नाम में v4');
    // v3: पहले सिर्फ़ "हेलो, नमस्ते <नाम>" — जवाब आने के बाद ही परिचय; privacy + मालिक का नंबर हर agent में
    const st = w.nodes.find(n => n.type === 'startCall');
    assert.match(st.data.greeting, /^हेलो, नमस्ते \{\{greet_name/, f + ': greeting');
    assert.doesNotMatch(st.data.greeting, /आराध्या|सत्यम/, f + ': greeting में परिचय नहीं होना चाहिए');
    assert.match(st.data.prompt, /जवाब आते ही परिचय/, f + ': Start prompt');
    assert.match(g.data.prompt, /कॉल की शुरुआत का नियम/); assert.match(g.data.prompt, /सिर्फ़ रजिस्टर्ड मोबाइल नंबर पर ही दी जाती है/);
    assert.match(g.data.prompt, /\{\{owner_phone\}\}/); assert.match(g.data.prompt, /\{\{app_text\}\}/);
    assert.equal(wh.data.payload_template.followup, '{{gathered_context.followup}}');
  }
});

test('Dograh pre-call fetch (incoming): सही key पर context, ग़लत key पर भी call न रुके', async () => {
  const bodyIn = { event: 'call_inbound', call_inbound: { agent_id: 20, workflow_run_id: 7, from_number: '+919000000001', to_number: '9429491500' } };
  const ok = (await one('SELECT cw_hook($1::jsonb) AS o', [JSON.stringify({ q: { k: 'K1' }, b: bodyIn })])).o;
  assert.equal(ok.call_inbound.initial_context.customer_name, 'Ram Store');
  assert.equal(ok.initial_context.ptype, 'customer');
  const bad = (await one('SELECT cw_hook($1::jsonb) AS o', [JSON.stringify({ q: { k: 'zzz' }, b: bodyIn })])).o;
  assert.equal(bad.ok, false);                       // JSON ही लौटता है — Dograh call चालू रखता है
  assert.equal(bad.call_inbound, undefined);
});

test('Emergency Wala v2: खाली बोरा (सूती/Plastic), Pouch roll, रोकड़ बिक्री, सत्तू रेसिपी, Storage Hall Fill', async () => {
  await put('sg_em_cfg', { from: '01-01-2026', owners: [], bagKg: 50,
    mats: [{ k: 'wheat', n: 'गेहूँ', unit: 'kg', limit: 0 }, { k: 'chana', n: 'चना दाल', unit: 'kg', limit: 0 }, { k: 'wroast', n: 'Wheat Roast', unit: 'kg', limit: 0 }, { k: 'jira', n: 'जीरा', unit: 'kg', limit: 0 }],
    use: [{ item: 'Atta Gold', m: 'a23', qpu: 1 }, { item: 'Atta 5kg', m: 'pouch5', qpu: 100 }],
    recipe: { Sattu: { chana: 0.6, wroast: 0.4 } } });
  await put('sg_em_in', []);
  await put('sg_em_hall', [{ id: 'h1', date: today, mat: 'a23', dir: 'in', qty: 500 }, { id: 'h2', date: today, mat: 'pouch5', dir: 'in', qty: 10 }, { id: 'h3', date: today, mat: 'chana', dir: 'in', qty: 1000 }]);
  // 100 बोरा आया: 60 सूती + 40 Plastic → सूती कटौती सिर्फ़ 60 × 0.7 = 42 kg. Wheat Roast / Chana notebook से
  await put('sg_nb_' + today, { maal: [
    { kind: 'rst', name: 'Kisan', pic: 100, plastic: 40, nett: 5000 },
    { kind: 'simple', sub: 'wheat_roast', cat: 'roast', qty: 200 }, { kind: 'simple', sub: 'chana_daal', cat: 'daal', qty: 300 }],
    rokad: [{ cut: false, items: [{ item: 'आटा', sub: 'गोल्ड', qty: 20 }, { item: 'सत्तू', sub: 'थैला 500g', qty: 100 }] }, { cut: true, items: [{ item: 'आटा', sub: 'गोल्ड', qty: 999 }] }, { fromArcpt: '9', items: [{ item: 'आटा', sub: 'गोल्ड', qty: 999 }] }] });
  await put('sg_arcpt_' + today, [{ no: '1', name: 'R', items: [{ name: 'Atta Gold', qty: '10' }, { name: 'Atta 5kg', qty: '250' }] }]);
  await put('sg_ord_' + today, [{ id: 'o', no: '1', name: 'Z', items: [{ name: 'Atta Gold', qty: '4' }] }]);
  const s = await api({ view: 'stock' });
  const m = Object.fromEntries(s.mats.map(x => [x.k, x]));
  assert.equal(Number(m.wheat.in), 5000 - 42);                       // सिर्फ़ सूती बोरे पर 700g कटौती
  assert.equal(Number(m.wheat.out), (10 + 20) * 50 + 250 * 5);       // Gold: रसीद 10 + रोकड़ 20 = 30 × 50kg; 5kg packet 250 × 5kg
  assert.equal(Number(m.a23.bal), 500 - 30);                         // आटा खाली बोरा: 10 (रसीद) + 20 (रोकड़)
  assert.equal(Number(m.pouch5.bal), 10 - 2.5);                      // 250 packet / 100 = 2.5 roll
  assert.equal(Number(m.chana.in), 1300);                            // Hall Fill 1000 + Notebook 300
  assert.equal(Number(m.chana.out), 100 * 0.5 * 0.6);                // सत्तू 100 × 500g × 0.6
  assert.equal(Number(m.wroast.in), 200); assert.equal(Number(m.wroast.out), 100 * 0.5 * 0.4);
  // गेहूँ 2750 kg = 55 बोरा ख़र्च → 40% Plastic, 60% सूती खाली बोरा
  assert.equal(Number(m.plastic.bal), 22); assert.equal(Number(m.jute.bal), 33);
  assert.equal(Number(m.a23.pend), 4); assert.equal(Number(m.wheat.pend), 200);   // pending order को चाहिए
  assert.equal(Number(s.wheatBags), 55);
});

// ---------- v3: कॉल से पहले पहचान + profile, Privacy, Owner Numbers ----------
test('v3: रजिस्टर्ड ग्राहक को सिर्फ़ अपना record (pending order, रसीद, पिछली कॉल); बिना रजिस्टर्ड को कुछ नहीं', async () => {
  await put('sg_ord_' + today, [
    { id: 'r1', no: '21', ts: '10:05 AM', name: 'Ram Store', address: 'Khagaria', src: 'wa', items: [{ name: 'Atta Gold', qty: 5 }, { name: 'Atta 10kg', qty: 0 }],
      deliv: [{ date: today, items: [{ name: 'Atta 10kg', qty: 12 }] }] },
    { id: 's1', no: '22', name: 'Shyam Kirana', address: 'Khagaria', items: [{ name: 'Sattu 500g', qty: 9 }] },
    { id: 'r2', no: '23', name: 'Ram Store', cancelled: true, items: [{ name: 'Chokar (30kg)', qty: 77 }] }]);
  await put('sg_arcpt_' + today, [{ no: '31', name: 'Ram Store', total: '4200.00', items: [{ name: 'Atta 10kg', qty: '12' }] }, { no: '32', name: 'Shyam Kirana', total: '900', items: [{ name: 'Besan 500g', qty: '3' }] }]);
  const c = (await api({ view: 'ctx', phone: '9000000001' })).ctx;
  assert.equal(c.ptype, 'customer'); assert.equal(c.greet_name, 'Ram Store जी'); assert.match(c.is_registered, /^हाँ/);
  assert.match(c.orders_text, /ऑर्डर नंबर 21/); assert.match(c.orders_text, /व्हाट्सएप पर/); assert.match(c.orders_text, /अभी भेजना बाक़ी: Atta Gold 5/);
  assert.match(c.orders_text, /पहले भेजा जा चुका: .*Atta 10kg 12/);
  assert.doesNotMatch(c.orders_text, /Sattu|Chokar/);                       // दूसरे का / cancel हुआ order नहीं
  assert.match(c.receipts_text, /रसीद नंबर 31: Atta 10kg 12 — कुल 4200 रुपये/); assert.doesNotMatch(c.receipts_text, /Besan/);
  assert.match(c.history_text, /हमने कॉल किया था\): Ram ji ne 5 bora/);
  assert.equal(c.owner_book, ''); assert.equal(c.owner_brief, '');
  assert.equal(c.owner_phone, '9 6 3 1 8 1 6 6 6 6'); assert.equal(c.owner_name, 'रवि जी'); assert.match(c.app_text, /प्ले स्टोर से सत्यम गोल्ड ऐप/);
  // बिना रजिस्टर्ड नंबर: किसी का कोई हिसाब context में जाता ही नहीं — AI चाहे तो भी नहीं बता सकती
  const n = (await api({ view: 'ctx', phone: '8888888888' })).ctx;
  assert.equal(n.ptype, 'new'); assert.equal(n.greet_name, 'सर'); assert.match(n.is_registered, /^नहीं/);
  assert.equal(n.rate_card, 'रेट मत बताओ।'); assert.equal(n.orders_text, ''); assert.equal(n.receipts_text, ''); assert.equal(n.owner_book, '');
  assert.doesNotMatch(JSON.stringify(n), /12500|1450|ऑर्डर नंबर 21|रसीद नंबर/);
  // सप्लायर: गेहूँ रेट + सिर्फ़ अपना हिसाब; आटा रेट / order नहीं
  const s = (await api({ view: 'ctx', phone: '9000000005' })).ctx;
  assert.equal(s.ptype, 'supplier'); assert.equal(s.greet_name, 'Kisan Ji जी'); assert.match(s.wheat_text, /2600 रुपये/); assert.equal(s.rate_card, 'रेट मत बताओ।'); assert.equal(s.orders_text, '');
  assert.equal((await api({ view: 'ctx', phone: '123' })).ok, false);
});

test('v3: 👑 Owner Numbers — रिश्ते वाला नाम, सबका बकाया / pending / stock; Dialpad से कॉल पर भी Owner पहचाना जाता है', async () => {
  const cfg = (await one(`SELECT value->'v' AS v FROM sg_store WHERE key='sg_call_cfg'`)).v;
  await put('sg_call_cfg', { ...cfg, owner: { name: 'रवि जी', phone: '9631816666' },
    owners: [{ phone: '9631816666', name: 'रवि', rel: 'मालिक', greet: 'रवि सर' }, { phone: '+91 90000 00003', name: 'सोनू', rel: 'भाई', greet: '' }] });
  await put('sg_call_book', [['Ram Store', 'KKG', 'deb', 12500, 3], ['Bina Number Wala', 'MNS', 'deb', 800, 1], ['Kisan Ji', 'GG', 'cred', 40000, 0]]);
  const o = (await one('SELECT cw_hook($1::jsonb) AS o', [JSON.stringify({ q: { k: 'K1' }, b: { event: 'call_inbound', call_inbound: { from_number: '+919631816666', to_number: '9429491500' } } })])).o.call_inbound.initial_context;
  assert.equal(o.ptype, 'owner'); assert.equal(o.greet_name, 'रवि सर'); assert.equal(o.relation, 'मालिक'); assert.equal(o.customer_name, 'रवि');
  assert.match(o.owner_book, /Ram Store \(KKG\) 12500 रुपये, 3 रसीद; Bina Number Wala \(MNS\) 800 रुपये/);   // जिसका नंबर नहीं भरा उसका भी
  assert.match(o.owner_book, /Kisan Ji 40000 रुपये/); assert.match(o.owner_book, /Ram Store \(Khagaria\): Atta Gold 5 \[ऑर्डर 21/); assert.match(o.owner_book, /Shyam Kirana.*Sattu 500g 9/);
  assert.match(o.owner_brief, /अब तक 2 ऑर्डर आए \(व्हाट्सएप से 1/); assert.match(o.owner_brief, /कुल pending ऑर्डर.*: 2/); assert.match(o.owner_brief, /आज 2 रसीद कटी, कुल 5100 रुपये/);
  assert.match(o.owner_brief, /ग्राहकों पर कुल बकाया: 13300 रुपये \(2 ग्राहक\)/); assert.match(o.owner_brief, /स्टॉक: .*गेहूँ/); assert.match(o.rate_card, /Atta Gold — 1500 रुपये/);
  // ग्राहक + Owner दोनों list में हो → Owner; greet ख़ाली → "नाम जी"
  const b = (await api({ view: 'ctx', phone: '9000000003' })).ctx;
  assert.equal(b.ptype, 'owner'); assert.equal(b.greet_name, 'सोनू जी');
  // उसी नंबर पर app (Dialpad) से outgoing कॉल → Owner ही
  await db.query(`DELETE FROM cw_queue`);
  await api({ action: 'enqueue', kind: 'manual', agent: 'out', items: [{ key: 'SHYAM KIRANA', name: 'Shyam Kirana', phone: '9000000003' }] });
  const j = await tick();
  assert.equal(j.body.initial_context.ptype, 'owner'); assert.equal(j.body.initial_context.greet_name, 'सोनू जी');   // v4: Dialpad / Schedule पर भी Owner
  assert.match(j.body.initial_context.owner_book, /Ram Store/); assert.equal(j.body.initial_context.direction, 'outbound');
  await db.query(`DELETE FROM cw_queue`);
  // Owner की incoming कॉल history में 👑 owner; "delivery टीम को बोल देती हूँ" → Follow-up filter
  await db.query('SELECT cw_finish($1::jsonb)', [JSON.stringify({ run_id: '950', caller: '+919631816666', direction: 'inbound', duration: '40', summary: 'Ravi sir ne pending order puche' })]);
  await db.query('SELECT cw_finish($1::jsonb)', [JSON.stringify({ run_id: '951', caller: '+919000000001', direction: 'inbound', duration: '55', summary: 'Order nahi pahucha',
    followup: 'Ram Store का ऑर्डर 21 जल्दी भेजना है', other_party_asked: 'Shyam Kirana का बकाया पूछा' })]);
  const h = await api({ view: 'calls', fu: '1' });
  assert.equal(h.calls.length, 1); assert.equal(h.calls[0].more.followup, 'Ram Store का ऑर्डर 21 जल्दी भेजना है'); assert.match(h.calls[0].more.other, /Shyam/);
  const ow = (await api({ view: 'calls', phone: '9631816666' })).calls[0];
  assert.equal(ow.ptype, 'owner'); assert.equal(ow.name, 'रवि');
  // Stock alert कॉल में भी Owner का सेव किया नाम
  await db.query(`INSERT INTO cw_queue (kind, agent, name, phone, ctx) VALUES ('alert','alert','Owner','9631816666','{"alert_text":"गेहूँ कम"}')`);
  const a = await tick();
  assert.equal(a.body.initial_context.greet_name, 'रवि सर'); assert.equal(a.body.initial_context.alert_text, 'गेहूँ कम');
  await db.query(`DELETE FROM cw_queue`);
});

test('v3: Incoming agent में Owner stage; Setup files सिर्फ़ login के बाद /api/setup-file से', async () => {
  const w = JSON.parse(await readFile(new URL('./dograh/2-incoming-all.json', import.meta.url), 'utf8')).workflow_definition;
  const ow = w.nodes.find(n => n.id === '5');
  assert.match(ow.data.prompt, /\{\{owner_book\}\}/); assert.match(ow.data.prompt, /\{\{owner_brief\}\}/);
  assert.match(w.edges.find(e => e.id === '1-5').data.condition, /Never choose this only because the caller says/);
  for (const id of ['2', '3', '4']) assert.doesNotMatch(w.nodes.find(n => n.id === id).data.prompt, /owner_book|owner_brief/);   // बाक़ी stage में सबका हिसाब कभी नहीं
  assert.match(w.nodes.find(n => n.id === '2').data.prompt, /मैं अभी चेक करके बता रही हूँ/);
  assert.match(w.nodes.find(n => n.id === '2').data.prompt, /डिलीवरी टीम को बोल देती हूँ/);
  assert.equal(w.nodes.find(n => n.type === 'startCall').data.pre_call_fetch_mode, 'always');
  const { onRequestGet } = await import('./functions/api/setup-file.js');
  const { SETUP_FILES } = await import('./functions/_lib/setup-files.js');
  assert.equal(Object.keys(SETUP_FILES).length, 8);
  assert.equal(SETUP_FILES['call-schema.sql'], await readFile(new URL('./call-schema.sql', import.meta.url), 'utf8'));
  const r = await onRequestGet({ request: new Request('https://x.test/api/setup-file?f=call-schema.sql'), env: {} });
  assert.equal(r.status, 401);
});

test('v4: 🩺 hook log — ग़लत key, caller ID ख़ाली, caller_number वाला body, उल्टे from/to; diag view', async () => {
  await db.query('DELETE FROM cw_hooklog');
  const hook = async (k, b) => (await one('SELECT cw_hook($1::jsonb) AS o', [JSON.stringify({ q: { k }, b })])).o;
  await hook('REPLACE_HOOK_KEY', { event: 'call_inbound', call_inbound: { from_number: '+919631816666' } });
  let d = await api({ view: 'diag' });
  assert.equal(d.logs[0].kind, 'badkey'); assert.match(d.logs[0].note, /REPLACE_HOOK_KEY/);
  const e = await hook('K1', { event: 'call_inbound', call_inbound: { agent_id: 32, workflow_run_id: 71, from_number: '', to_number: '9429491500' } });
  assert.equal(e.initial_context.ptype, 'new');
  const c = await hook('K1', { caller_number: '09631816666', called_number: '9429491500', workflow_run_id: 72 });    // बदला हुआ body, आगे 0
  assert.equal(c.initial_context.ptype, 'owner'); assert.equal(c.initial_context.greet_name, 'रवि सर');
  const r = await hook('K1', { event: 'call_inbound', call_inbound: { from_number: '9429491500', to_number: '+919000000001' } });   // from / to उल्टे
  assert.equal(r.initial_context.customer_name, 'Ram Store');
  d = await api({ view: 'diag' });
  assert.deepEqual(d.logs.slice(0, 3).map(l => [l.kind, l.ptype]), [['precall', 'customer'], ['precall', 'owner'], ['precall', 'new']]);
  assert.match(d.logs[0].note, /उल्टे/); assert.match(d.logs[2].note, /नंबर नहीं भेजा/); assert.equal(d.logs[2].agent_id, '32'); assert.equal(d.owners, 2);
});
