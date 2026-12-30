// Exercise the built page in a shared classic-script realm, with no live API calls.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { setImmediate as tick, setTimeout as wait } from 'node:timers/promises';
import { JSDOM, VirtualConsole } from 'jsdom';

const today=new Date().toLocaleDateString('en-GB').replaceAll('/','-');
const key='sg_nb_'+today;
const bill={serial:1,kind:'rst',name:'Ram',address:'Bikram',nett:100,rate:12};
const read=file=>fs.readFileSync(new URL('dist/'+file,import.meta.url),'utf8');
function database(){
  const data={
    [key]:{maal:[bill],nagad:[],totals:{}},
    ['sg_wrcpt_'+today]:[{serial:1,no:31,finalPay:1000.50}],
    sg_mobiles:{RAM:'9000000001'}
  };
  return new Map(Object.entries(data).map(([key,value])=>[key,{key,value,updated_at:1}]));
}
async function browser(t,db,{signedIn=true,missingApp=false,hash=''}={}){
  const errors=[],loaded=[];
  const vc=new VirtualConsole(); vc.on('jsdomError',err=>errors.push(err.message));
  const dom=new JSDOM(read('index.html'),{url:'https://fixture.test/'+hash,runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
  const w=dom.window, q=s=>w.document.querySelector(s);
  t.after(()=>{ w.close(); assert.deepEqual(errors,[]); });
  w.scrollTo=()=>{};
  const snapshot=()=>({ok:true,rows:[...db.values()]});
  w.XMLHttpRequest=class {
    open(){} setRequestHeader(){} send(){ this.status=200; this.responseText=JSON.stringify(snapshot()); }
  };
  w.fetch=async(url,opts={})=>{
    if(url==='/api/login'){
      if(opts.body) signedIn=JSON.parse(opts.body).password==='test';
      return Response.json({ok:signedIn},{status:signedIn?200:401});
    }
    if(url==='/api/sync?full=1') return Response.json(snapshot());
    if(url==='/api/sync' && opts.method==='POST'){
      for(const row of JSON.parse(opts.body).items) db.set(row.key,row);
      return Response.json({ok:true});
    }
    throw Error('Unexpected request: '+url);
  };
  function run(file){
    loaded.push(file);
    assert.match(file,/^[\w-]+\.[a-f0-9]{16}\.js$/);
    if(missingApp && file.startsWith('app.')) return;
    vm.runInContext(read(file),dom.getInternalVMContext(),{filename:file});
  }
  const append=w.document.body.appendChild.bind(w.document.body);
  w.document.body.appendChild=el=>{
    if(el.tagName!=='SCRIPT') return append(el);
    run(el.getAttribute('src')); el.onload(); return el;
  };
  run(q('body > script[src]').getAttribute('src'));
  await tick();
  return {w,q,loaded,click:s=>q(s).click(),nb:()=>JSON.parse(w.localStorage.getItem(key))};
}

test('production login waits for authentication, loads fingerprinted assets once and opens Home',async t=>{
  const {w,q,click,loaded}=await browser(t,database(),{signedIn:false});
  assert.equal(loaded.length,1);
  q('#lg-phone').value='test'; q('#lg-pass').value='wrong'; click('.login-go'); await tick();
  assert.equal(loaded.length,1); assert.match(q('#login-err').textContent,/गलत/);
  q('#lg-pass').value='test'; click('.login-go'); await tick();
  assert.ok(q('#home-screen.active')); assert.equal(typeof w.sgStart,'function');
  assert.equal(loaded.filter(f=>f.startsWith('app.')).length,1);
  assert.equal(q('#lg-pass').value,''); assert.equal(w.tvBuild().cred[0].bal,1000.5);
});

test('missing app after successful authentication shows reload, not a raw TypeError',async t=>{
  const {q}=await browser(t,database(),{missingApp:true});
  assert.ok(q('#login-screen.active')); assert.match(q('#login-err').textContent,/दोबारा/);
  assert.equal(q('.login-go').type,'button');
});

test('नगद नाम partial payment, edit, cut and restore feed bills, totals, S.Book and sync',async t=>{
  const db=database();
  const {w,q,click,nb}=await browser(t,db,{hash:'#notebook'});
  assert.ok(q('#notebook-screen.active'));
  click('[data-add="nagad"]');
  q('#ng-serial').value='1';q('#ng-serial').dispatchEvent(new w.Event('input'));
  assert.match(q('#ng-balance').textContent,/Due ₹1,000.5/);
  q('#ng-amt').value='200.50'; const save=q('#ng-save');save.click();save.click();
  const creditor=()=>w.tvBuild().cred[0];
  assert.equal(nb().nagad.length,1);assert.equal(nb().totals.nagadFinal,200.5);
  assert.equal(creditor().openBills,1);assert.equal(creditor().bal,800);
  assert.match(q('.bill-paid').textContent,/Paid ₹200.5 · Due ₹800/);
  w.openNagad(0); q('#ng-amt').value='300.50';click('#ng-save');
  assert.equal(creditor().bal,700);
  w.openEntryOptions('nagad',0);click('#eo-cut');assert.equal(creditor().bal,1000.5);
  w.openCutManage('nagad',0);click('#cm-restore');assert.equal(creditor().bal,700);
  click('[data-go="sbook"]');assert.match(q('#sb-col-nagad').textContent,/300.5.*माल #1/);
  w.sgSync.push();await tick();
  assert.equal(w.sgSync.status().pending,0);assert.equal(db.get(key).value.nagad.length,1);
  assert.equal(db.get('sg_wa_cust').value['9000000001'].due,700);
  const other=await browser(t,db,{hash:'#notebook'});
  assert.equal(other.w.tvBuild().cred[0].bal,700);
  db.get(key).value.nagad[0].amount=500.5; db.get(key).updated_at++;
  other.w.sgSync.pull(); await tick();
  assert.match(other.q('.bill-paid').textContent,/Due ₹500/);
  other.w.save();assert.equal(other.nb().nagad[0].amount,500.5);
});

test('Creditors Paid on an older bill writes once to today, preserves alias and A/C mode',async t=>{
  const db=database(),old='01-01-2020',oldKey='sg_nb_'+old;
  db.set(oldKey,{key:oldKey,value:{maal:[bill]},updated_at:1});
  db.set('sg_tv_alias',{key:'sg_tv_alias',value:{RAM:{name:'Ramu'}},updated_at:1});
  const {w,click,q,nb}=await browser(t,db,{hash:'#tally'});
  click('[data-tvgo="cd"]');click('[data-tvgo="cred"]');click('[data-open="RAM"]'); await wait(320);
  w.tvPaidUnlock();const now=new Date();
  q('#tv-pw').value='R'+(now.getHours()%12||12)+String(now.getDate()).padStart(2,'0');
  click('#tv-pwg');click('[data-pay]');
  q('#tv-bill').value='0';q('#tv-bill').dispatchEvent(new w.Event('change'));
  assert.equal(q('#tv-pa').value,'1200');q('#tv-pm').value='online';
  const button=q('#tv-ps');button.click();button.click();
  assert.equal(nb().nagad.length,1);assert.equal(nb().nagad[0].billDate,old);
  assert.equal(nb().totals.nagadFinal,0);assert.equal(nb().totals.nagadAC,1200);
  assert.equal(w.tvBuild().cred.length,1);assert.equal(w.tvBuild().cred[0].bal,1000.5);
  assert.match(q('.pfgrid').textContent,/पूरा Paid/);
  click('#tv-back');assert.match(q('.tvpaid').textContent,/1,200/);
  w.sgSync.push();await tick();assert.equal(db.get('sg_wa_cust').value['9000000001'].due,1000.5);
  click('[data-go="notebook"]'); w.openNagad(0);q('#ng-amt').value='800';click('#ng-save');
  assert.equal(nb().nagad[0].billDate,old); assert.equal(w.tvBuild().cred[0].due[0].remaining,400);
});

test('Logout और Order Book का WhatsApp button नहीं; Wheat Fill page अधूरी RST receipt लाल दिखाता और भरता है',async t=>{
  const db=database(), slips='sg_wrcpt_'+today;
  db.get(key).value.maal=[{serial:1,kind:'rst',name:'Ram',address:'Bikram',pic:10,rst:'758',gross:280,rate:null},
    {serial:2,kind:'fill',name:'Shyam',weights:[50,50],fillTotal:100,rate:27}];
  db.set(slips,{key:slips,updated_at:1,value:[{serial:1,no:'31',mode:'rst',name:'Ram',address:'Bikram',bags:'10',gross:'280',tare:'',net:'',totalWt:0,rate:0,finalPay:0}]});
  const {w,q,click,nb}=await browser(t,db,{hash:'#print'});
  const rows=sel=>w.document.querySelectorAll(sel).length;
  const type=(sel,v)=>{ q(sel).value=v; q(sel).dispatchEvent(new w.Event('input',{bubbles:true})); };
  assert.equal(q('#logout'),null); assert.equal(q('#ob-wa-btn'),null); assert.ok(q('#wa-main-btn'));
  click('#ph-print-btn'); assert.ok(q('#pc-atta') && q('#pc-wheat')); click('#pc-wfill');
  assert.ok(q('#wheatfill-screen.active'));
  assert.equal(rows('.wf-row'),2); assert.equal(rows('.wf-row.red'),1);       // FILL वाली लाल नहीं
  assert.match(q('.wf-row.red').textContent,/Ram.*Nett Weight बाक़ी/s); assert.equal(q('.wf-row.red .wf-no').textContent,'31');
  type('#wf-q','shyam'); assert.equal(rows('.wf-row'),1); assert.equal(rows('.wf-row.red'),0);
  type('#wf-q',''); click('[data-wffill]');
  type('#wf-tare','10'); assert.equal(q('#wf-nett').value,'270');
  type('#wf-rate','27'); click('#wf-save');
  assert.equal(nb().maal[0].nett,270); assert.equal(nb().maal[0].rate,27); assert.equal(nb().maal[0].tare,10);
  const slip=JSON.parse(w.localStorage.getItem(slips))[0];
  assert.equal(slip.net,'270.00'); assert.equal(slip.finalPay,7290);
  assert.equal(rows('.wf-row.red'),0); assert.equal(rows('[data-wffill]'),0);
  assert.equal(w.tvBuild().cred.find(p=>p.key==='RAM').bal,7290);
  const doc=w.printDocHTML('<div class="notebook"></div>',true,false,true);
  assert.match(doc,/class="sp sp-l"/); assert.match(doc,/class="sp sp-p"/); assert.match(doc,/orientation:portrait/);
});

test('Notebook print गेहूँ का Rate भरने के बाद ही होता है; Change View क्या बदला और कितनी बार दिखाता है',async t=>{
  const db=database();
  db.get(key).value.maal=[{serial:1,kind:'rst',name:'Ram',address:'Bikram',pic:5,rate:null}];
  const {w,q,click,nb}=await browser(t,db,{hash:'#notebook'});
  let printed=0; w.printDocument=()=>{ printed++; };
  for(let i=0;i<3;i++) click('#nb-date-l');
  await wait(520);
  assert.equal(printed,0); assert.equal(w.document.querySelectorAll('.wr-rate').length,1);
  click('#wr-save'); assert.equal(printed,0);                                   // खाली Rate → Print नहीं
  q('.wr-rate').value='27'; click('#wr-save');
  assert.equal(printed,1); assert.equal(nb().maal[0].rate,27); assert.equal(nb().maal[0].nett,undefined);
  w.openMaalRate(0); q('#mr-rate').value='28'; click('#mr-save');
  w.openMaalRate(0); q('#mr-rate').value='29'; click('#mr-save');
  click('#rec-chg-btn');
  const text=q('#chg-body').textContent;
  assert.match(text,/कुल 3 बदलाव/); assert.match(text,/Rate भरा \(Print\)/);
  assert.match(text,/Rate: 27 → 28/); assert.match(text,/Rate: 28 → 29/); assert.match(text,/#3 · कुल 3 बार/);
});
