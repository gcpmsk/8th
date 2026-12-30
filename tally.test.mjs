/* Tally View regression tests — node --test tally.test.mjs  (needs: npm i --no-save jsdom) */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let JSDOM; try { ({ JSDOM } = require('jsdom')); } catch (e) { JSDOM = null; }
const T = '29-11-2026';

function boot(seed) {
  const w = new JSDOM('<div id="tv-body"></div>', { runScripts: 'outside-only', url: 'http://localhost/' }).window;
  w.eval(`var fmt=n=>String(n), esc=s=>String(s), toast=m=>{window.__toast=m};
    function closePopup(){var p=document.getElementById('live-popup');if(p)p.remove();}
    function popup(o){closePopup();var b=document.createElement('div');b.id='live-popup';b.innerHTML='<div>'+o.title+o.body+o.foot+'</div>';document.body.appendChild(b);if(o.onOpen)o.onOpen(b);return b;}
    var DATE='${T}', CUR_DATE=DATE, DB={maal:[]}, renderAll=function(){}, go=function(){};`);
  for (const k in seed) w.localStorage.setItem(k, JSON.stringify(seed[k]));
  w.eval('DB=' + JSON.stringify(seed['sg_nb_' + T] || { maal: [] }));
  w.eval(fs.readFileSync(new URL('./tally.js', import.meta.url), 'utf8') +
    ';window.__t={tvBuild,TVS,tvRender,tvRefresh,tvDueLineEdit,tvUploadPreview,tvRowsHTML};');
  return w;
}
const nb = () => ({ opening: 0, rokad: [], jama: [], kharch: [], inhome: [], receipts: [], nagad: [],
  maal: [{ name: 'Ram', address: 'Bikram', kind: 'simple', amount: 1000, qty: 10, rate: 100, ts: '10:00 AM', cat: 'wheat' }] });
const q = (w, s) => w.document.querySelector(s);
const skip = !JSDOM && 'jsdom not installed';

test('Due edit survives a later notebook save (stale DB bug)', { skip }, () => {
  const w = boot({ ['sg_nb_' + T]: nb() }); const t = w.__t;
  t.TVS.view = 'profile'; t.TVS.profile = { key: 'RAM', kind: 'cred' }; t.tvRender();
  t.tvDueLineEdit(0); q(w, '#tv-de').value = '1500'; q(w, '#tv-des').click();
  w.eval("localStorage.setItem('sg_nb_'+DATE,JSON.stringify(DB))");   // notebook's own save()
  t.tvRefresh(); assert.equal(t.tvBuild().cred[0].dueT, 1500);
});

test('Due line opens on 2 or 3 clicks', { skip }, async () => {
  const w = boot({ ['sg_nb_' + T]: nb() }); const t = w.__t;
  t.TVS.view = 'profile'; t.TVS.profile = { key: 'RAM', kind: 'cred' }; t.tvRender();
  const line = q(w, '[data-dueedit]');
  for (let n = 2; n <= 3; n++) {
    for (let i = 0; i < n; i++) line.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    await new Promise(r => setTimeout(r, 450));
    assert.ok(q(w, '#tv-de'), n + ' clicks should open edit'); w.eval('closePopup()');
  }
  line.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 450)); assert.ok(!q(w, '#tv-de'), '1 click must not open');
});

test('Upload preview: Due/Paid OFF saves only name+address', { skip }, () => {
  const w = boot({}); const t = w.__t;
  t.tvUploadPreview('cred', [{ key: 'A', name: 'Amit', address: 'Patna', debit: 500, credit: 200 },
                              { key: 'B', name: 'Bablu', address: '', debit: 300, credit: 0 }], 'x.pdf');
  q(w, '[data-od="0"]').click(); q(w, '[data-op="0"]').click();       // Amit: both off
  q(w, '#tvup-sv').click();
  const keys = Object.keys(w.localStorage).filter(k => k.startsWith('sg_tvup_'));
  const rec = keys.map(k => JSON.parse(w.localStorage.getItem(k)));
  const amit = rec.find(r => r.name === 'Amit'), bab = rec.find(r => r.name === 'Bablu');
  assert.deepEqual([amit.due, amit.paid, amit.address], [0, 0, 'Patna']);
  assert.deepEqual([bab.due, bab.paid], [300, 0]);
});

test('Upload preview: global Due band + double Submit saves once', { skip }, () => {
  const w = boot({}); const t = w.__t;
  t.tvUploadPreview('deb', [{ key: 'A', name: 'Amit', address: 'Patna', debit: 500, credit: 200 }], 'x.pdf');
  q(w, '#tvup-gd').click(); const sv = q(w, '#tvup-sv'); sv.click(); sv.click();
  const keys = Object.keys(w.localStorage).filter(k => k.startsWith('sg_tvup_'));
  assert.equal(keys.length, 1);
  const r = JSON.parse(w.localStorage.getItem(keys[0])); assert.deepEqual([r.due, r.paid], [0, 200]);
});

test('Creditors list also shows Staff', { skip }, () => {
  const w = boot({ sg_staff: ['Sonu'], ['sg_nb_' + T]: nb(), sg_staff_profile: { SONU: { address: 'mill', salary: 9000 } } }); const t = w.__t;
  t.TVS.view = 'cred'; t.TVS.chip = 'all'; t.TVS.q = '';
  const html = t.tvRowsHTML(); assert.ok(html.includes('Sonu') && html.includes('Ram'));
});

test('serial payments take priority, FIFO covers multiple bills and excess is advance', {skip}, () => {
  const data=nb();
  data.maal=[1,2,3].map(serial=>({...data.maal[0],serial,amount:100}));
  data.nagad=[{name:'RAM',amount:120},{name:'Ram',serialRef:3,amount:10,mode:'home'},
    {name:'Ram',serialRef:3,amount:30},{name:'Ram',amount:25,cut:true}];
  const w=boot({['sg_nb_'+T]:data});
  const p=w.__t.tvBuild().cred[0];
  assert.deepEqual(Array.from(p.due,b=>b.remaining),[0,80,60]);
  assert.deepEqual([p.bal,p.paidT,p.openBills],[140,160,2]);
  data.nagad.push({name:'Ram',amount:150.25});
  w.localStorage.setItem('sg_nb_'+T,JSON.stringify(data));
  const paid=w.__t.tvBuild(true).cred[0];
  assert.deepEqual([paid.bal,paid.paidT,paid.openBills],[-10.25,310.25,0]);
  assert.match(w.__t.tvRowsHTML(),/Advance ₹10.25/);
  w.close();
});

test('a payment linked to a supplier bill is not also a staff withdrawal', {skip}, () => {
  const data=nb();data.maal[0].serial=1;
  data.nagad=[{name:'Ram',serialRef:1,amount:70},{name:'Ram',amount:120,address:'mill staff'}];
  const w=boot({['sg_nb_'+T]:data,sg_staff:['Ram']});
  const {cred,staff}=w.__t.tvBuild();
  assert.equal(cred[0].bal,930);assert.equal(staff[0].dueT,120);
  w.close();
});
