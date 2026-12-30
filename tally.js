/* =========================================================
   📊 TALLY VIEW  —  C/D (Creditors / Debtors / Other) + Mill Kharch
   पूरा नया system — पुराना tally हटा दिया गया
   सारा data notebook (sg_nb_*), Atta receipt (sg_arcpt_*),
   Wheat slip (sg_wrcpt_*), Attendance (sg_staff) से अपने आप बनता है
========================================================= */
'use strict';

/* ---------- छोटे helpers ---------- */
const tvN   = v => { const n = parseFloat(String(v).replace(/,/g,'')); return isNaN(n) ? 0 : n; };
const tvK   = s => String(s||'').trim().toUpperCase().replace(/\s+/g,' ');
const tvE   = s => (typeof esc==='function' ? esc(s) : String(s??''));
const tvPaise = n => Math.round(tvN(n)*100);
const tvF = n => typeof fmt==='function' ? fmt(tvPaise(n)/100) : String(tvPaise(n)/100);
function tvDV(d){ const m=/^(\d{2})-(\d{2})-(\d{4})$/.exec(d||''); return m? (+m[3])*10000+(+m[2])*100+(+m[1]) : 0; }
function tvToday(){ const d=new Date(); return `${String(d.getDate()).padStart(2,'0')}-${String(d.getMonth()+1).padStart(2,'0')}-${d.getFullYear()}`; }
function tvAge(d){ const p=/^(\d{2})-(\d{2})-(\d{4})$/.exec(d||''); if(!p) return 0;
  const t=new Date(+p[3],+p[2]-1,+p[1]); return Math.max(0, Math.floor((Date.now()-t.getTime())/864e5)); }
function tvDates(prefix){ const o=[]; for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); if(k&&k.indexOf(prefix)===0) o.push(k.slice(prefix.length)); } return o.sort((a,b)=>tvDV(a)-tvDV(b)); }
function tvJSON(k,dflt){ try{ const v=JSON.parse(localStorage.getItem(k)); return v==null?dflt:v; }catch(e){ return dflt; } }
function tvSet(k,v){ try{ localStorage.setItem(k,JSON.stringify(v)); }catch(e){} }
function tvArr(k){ const v=tvJSON(k,[]); return Array.isArray(v)?v:[]; }

/* ---------- persistent stores ---------- */
const TV_MOB    = 'sg_mobiles';        // { NAMEKEY : "9999999999" }
const TV_LIMIT  = 'sg_deb_limit';      // { NAMEKEY : 4 }
const TV_SCRED  = 'sg_staff_credit';   // { NAMEKEY : { "08-2026": 12000 } }
const TV_SCARRY = 'sg_staff_carry';    // { NAMEKEY : amount carried to next month }
const TV_SPROF  = 'sg_staff_profile';  // { NAMEKEY : {address, mob, salary} }  — Staff (Cr) title पर click करके भरें
function tvSProf(k){ return (tvJSON(TV_SPROF,{})||{})[k]||{}; }
const TV_ALIAS  = 'sg_tv_alias';       // { NAMEKEY : {name, address} } — profile के title पर 3 बार click करके नाम/पता बदलें
function tvAlias(k){ return (tvJSON(TV_ALIAS,{})||{})[k]||null; }
const TV_PROD   = 'sg_mk_products';    // ["Loading","Unloading",...]
const TV_MAN    = 'sg_tv_manual';      // manual Debtor/Creditor parties
function tvMob(k){ return (tvJSON(TV_MOB,{})||{})[k]||''; }
function tvSetMob(k,v){ const m=tvJSON(TV_MOB,{})||{}; if(v) m[k]=v; else delete m[k]; tvSet(TV_MOB,m); }
const TV_CMOB   = 'sg_call_mobiles';   // { NAMEKEY : "9999999999" } — Call Wala number (AI कॉल); ख़ाली = WhatsApp वाला ही
function tvCallMob(k){ return (tvJSON(TV_CMOB,{})||{})[k]||tvMob(k); }
function tvSetCallMob(k,v){ const m=tvJSON(TV_CMOB,{})||{}; if(v) m[k]=v; else delete m[k]; tvSet(TV_CMOB,m); }
function tvLimit(k){ const l=tvJSON(TV_LIMIT,{})||{}; return tvN(l[k])||2; }
function tvSetLimit(k,v){ const l=tvJSON(TV_LIMIT,{})||{}; l[k]=v; tvSet(TV_LIMIT,l); }

const TV_PROD_DEFAULT = ['Loading','Unloading','भाड़ा (Bhara)','Overtime','बिजली बिल'];
function tvProducts(){ const p=tvArr(TV_PROD); return p.length? p : TV_PROD_DEFAULT.slice(); }
function tvAddProduct(n){ n=(/e-?rikshaw|ई.?रिक्शा/i.test(String(n||''))?'भाड़ा (Bhara)':n); const p=tvProducts(); if(!p.includes(n)) p.push(n); tvSet(TV_PROD,p); }

const TV_VEHICLES = [
  {no:'BR34GA8293', kind:'pickup', label:'Pickup',      icon:'🛻', col:'#e67e22'},
  {no:'BR34GA8447', kind:'cngvan', label:'CNG Van',     icon:'🚐', col:'#2980b9'},
  {no:'BR34U9778',  kind:'bike',   label:'Bike',        icon:'🏍️', col:'#8e44ad'},
  {no:'WA24AE4843', kind:'car',    label:'Car (Diesel)',icon:'🚗', col:'#16a085'}
];
window.TV_VEHICLES = TV_VEHICLES;

const TV_AREAS = [
  {code:'BKP', pat:/बिक्रम|bikram/i},   {code:'PLG', pat:/पालीगंज|paliganj/i},
  {code:'NBT', pat:/नौबतपुर|naubatpur/i},{code:'DLM', pat:/दुल्हिन|dulhin/i},
  {code:'KJR', pat:/कंचनपुर|kanchan/i}, {code:'PTN', pat:/पटना|patna/i}
];
function tvArea(addr){
  const s=String(addr||'').trim();
  if(!s) return 'OTHER';
  for(const a of TV_AREAS) if(a.pat.test(s)) return a.code;
  return s.split(/[\s,]+/)[0].toUpperCase().slice(0,10);
}

/* =========================================================
   DATA ENGINE — सारे दिनों का notebook + receipts पढ़ कर ledger
========================================================= */
function tvNB(d){ const x=tvJSON('sg_nb_'+d,null); if(!x) return null;
  ['rokad','jama','maal','nagad','kharch','inhome','receipts'].forEach(k=>{ if(!Array.isArray(x[k])) x[k]=[]; }); return x; }

/* माल आवत entry की final amount + receipt no */
function tvMaalAmt(m,wh){
  if(m.kind==='simple') return {amt: tvN(m.amount)|| tvN(m.qty)*tvN(m.rate), rno:'', final:true};
  if(wh && tvN(wh.finalPay)>0) return {amt:tvN(wh.finalPay), rno:String(wh.no||m.rst||''), final:true};
  const wt = (m.kind==='fill') ? tvN(m.fillTotal) : tvN(m.nett);
  return {amt: wt*tvN(m.rate), rno:String(m.rst||''), final: wt>0 && tvN(m.rate)>0};
}

// Rebuild allocations from the original entries. Edits, cuts and restores must
// never require a second write to the original bill or to an older notebook.
function tvSettleCreditor(p){
  const bills=p.due.filter(d=>!d.cut).sort((a,b)=>tvDV(a.date)-tvDV(b.date));
  const bySerial=new Map();
  const ref=(date,serial)=>date+':'+Number(serial);
  for(const bill of bills){
    bill.remaining=tvPaise(bill.amt)/100;
    if(bill.serial) bySerial.set(ref(bill.date,bill.serial),bill);
  }
  // Reserve payments for their selected माल आवत first. Unassigned money
  // (including excess and opening advances) settles oldest bills first.
  let pool=0;
  for(const payment of p.paid){
    if(payment.cut) continue;
    let amount=tvPaise(payment.amt);
    const bill=payment.serialRef && bySerial.get(ref(payment.billDate,payment.serialRef));
    if(bill){
      const used=Math.min(amount,tvPaise(bill.remaining));
      bill.remaining=(tvPaise(bill.remaining)-used)/100;
      amount-=used;
    }
    pool+=amount;
  }
  for(const bill of bills){
    const used=Math.min(pool,tvPaise(bill.remaining));
    pool-=used;
    bill.remaining=(tvPaise(bill.remaining)-used)/100;
    bill.paidAmt=(tvPaise(bill.amt)-tvPaise(bill.remaining))/100;
  }
  p.openBills=bills.filter(d=>d.remaining>0).length;
}

/* पूरा C/D ledger — cache के साथ */
let TV_CACHE=null;
function tvBuild(force){
  if(TV_CACHE && !force) return TV_CACHE;
  const cred=Object.create(null), deb=Object.create(null), staffPaid=Object.create(null);
  const aliases=tvJSON(TV_ALIAS,{});
  const aliasKeys=new Map();
  for(const [key,profile] of Object.entries(aliases)){
    const name=tvK(profile?.name);
    if(name) aliasKeys.set(name,aliasKeys.has(name)?null:key);
  }
  const staffNames = new Set((tvArr('sg_staff')||[]).map(tvK));
  for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i);
    if(k && k.indexOf('sg_att_')===0){ const a=tvJSON(k,{}); (a.staff||[]).forEach(n=>staffNames.add(tvK(n))); } }

  const C = (map,name,addr,key=tvK(name)) => { if(!key) return null;
    if(!map[key]) map[key]={key,name:String(name).trim(),address:addr||'',due:[],paid:[],cats:{}};
    if(addr && !map[key].address) map[key].address=addr; return map[key]; };

  const payments=[];
  const dates = tvDates('sg_nb_');
  /* --- notebook --- */
  dates.forEach(date=>{
    const db=tvNB(date); if(!db) return;
    const slips=new Map(tvArr('sg_wrcpt_'+date).filter(r=>r.serial).map(r=>[Number(r.serial),r]));
    /* माल आवत खाते → CREDITOR due (हमें देना है) */
    (db.maal||[]).forEach((m,mi)=>{
      if(!m.name) return;
      const cat = m.cat || 'wheat';
      const c=C(cred,m.name,m.address); if(!c) return;
      const slip=slips.get(Number(m.serial));
      const A=tvMaalAmt(m,slip);
      c.cats[cat]=1;
      const ov=(m.tvAmt!==undefined&&m.tvAmt!==null)?tvN(m.tvAmt):null;
      c.due.push({date, amt:(ov!==null?ov:A.amt), cut:!!m.cut||!!m.tvCut, final:A.final, cat, sub:m.sub||'',
        src:'maal', sdate:date, sidx:mi, oldAmt:(m.tvAmtOld!==undefined?tvN(m.tvAmtOld):null), ets:m.tvEts||'', edate:m.tvEdate||'',
        label:(m.label||'Wheat'), rno:A.rno, serial:m.serial,
        qty:(m.kind==='fill'? m.fillTotal : (m.kind==='simple'? m.qty : m.nett)),
        unit:(m.kind==='simple'? (m.qtyUnit||'') : 'kg'), rate:m.rate, ts:m.ts||'', idx:mi,
        rdate:slip?.dateStr || date});
    });
    db.nagad.forEach(n=>payments.push({date,n}));
    /* जमा नाम खाते → DEBTOR से मिला payment */
    (db.jama||[]).forEach(j=>{
      if(!j.name) return; const d=C(deb,j.name,j.address); if(!d) return;
      d.paid.push({date, amt:tvN(j.amount), cut:!!j.cut, ts:j.ts||'', mode:(tvN(j.online)>0?'A/C':'Cash')});
    });
  });

  /* --- Atta Receipt (बिक्री) → DEBTOR due --- */
  tvDates('sg_arcpt_').forEach(date=>{
    tvArr('sg_arcpt_'+date).forEach((r,ri)=>{
      /* ⚠️ हमेशा English नाम/पता — notebook में English ही लिखा जाता है, वरना दो debtors बन जाते हैं */
      const nm=r.name||r.nameHi; if(!nm) return;
      const d=C(deb,nm,r.address||r.addressHi); if(!d) return;
      const ov=(r.tvAmt!==undefined&&r.tvAmt!==null)?tvN(r.tvAmt):null;
      d.due.push({date, amt:(ov!==null?ov:tvN(r.total)), cut:!!r.cancelled||!!r.tvCut, rno:String(r.no||''), ts:r.ts||'',
        src:'arcpt', sdate:date, sidx:ri, oldAmt:(r.tvAmtOld!==undefined?tvN(r.tvAmtOld):null), ets:r.tvEts||'', edate:r.tvEdate||'',
        rdate:r.dateStr||date, items:(r.items||[]).map(x=>`${x.name} ${x.qty}`).join(', '), final:true});
    });
  });

  /* --- Manual Debtor / Creditor entries --- */
  tvArr(TV_MAN).forEach((p,pi)=>{
    const map = p.kind==='deb' ? deb : cred;
    const o = C(map, p.name, p.address); if(!o) return;
    if(p.mob && !tvMob(o.key)) tvSetMob(o.key, p.mob);
    if(tvN(p.due)>0)  o.due .push({date:p.date||tvToday(), amt:tvN(p.due),  final:true, manual:true, ts:p.ts||'', label:p.note||'Manual',
      src:'man', sidx:pi, cut:!!p.tvCut, oldAmt:(p.tvAmtOld!==undefined?tvN(p.tvAmtOld):null), ets:p.tvEts||'', edate:p.tvEdate||''});
    if(tvN(p.paid)>0) o.paid.push({date:p.date||tvToday(), amt:tvN(p.paid), manual:true, ts:p.ts||'', mode:p.mode||'Cash'});
    o.manual=true;
  });

  /* --- PDF Upload entries — हर party की अपनी sg_tvup_ key (database में name-by-name, वहाँ से edit भी) --- */
  for(let i=0;i<localStorage.length;i++){
    const k=localStorage.key(i); if(!k||k.indexOf('sg_tvup_')!==0) continue;
    const p=tvJSON(k,null); if(!p||!p.name) continue;
    const map=p.kind==='deb'?deb:cred;
    const o=C(map,p.name,p.address); if(!o) continue;
    if(p.mob && !tvMob(o.key)) tvSetMob(o.key,p.mob);
    if(tvN(p.due)>0)  o.due .push({date:p.date||tvToday(), amt:tvN(p.due), final:true, manual:true, ts:p.ts||'', label:p.note||'PDF Upload',
      src:'up', skey:k, cut:!!p.tvCut, oldAmt:(p.tvAmtOld!==undefined?tvN(p.tvAmtOld):null), ets:p.tvEts||'', edate:p.tvEdate||''});
    if(tvN(p.paid)>0) o.paid.push({date:p.date||tvToday(), amt:tvN(p.paid), manual:true, ts:p.ts||'', mode:'PDF'});
    o.manual=true;
  }

  // Resolve old alias-only payments after all bill owners (including uploads)
  // are known. An exact owner always takes priority over an alias.
  /* नगद नाम खाते → creditor / staff को दिया हुआ payment */
  payments.forEach(({date,n})=>{
    if(!n.name) return;
    const name=tvK(n.name);
    const key=tvK(n.partyKey) || (cred[name] ? name : aliasKeys.get(name)) || name;
    const rec={date, amt:tvN(n.amount), cut:!!n.cut, ts:n.ts||'', mode:n.mode||'cash', item:n.item||'', items:n.item||'', label:(n.mode==='home'?'Home':''), qty:n.qty, unit:n.qtyUnit||'', rate:n.rate, final:true, rdate:date};
    if(n.serialRef){ rec.serialRef=n.serialRef; rec.billDate=n.billDate||date; }
    if(staffNames.has(key) && !n.serialRef && !n.partyKey){
      (staffPaid[key]=staffPaid[key]||[]).push(rec);
      return;
    }
    const c=C(cred,n.name,n.address,key);
    if(c){ c.paid.push(rec); c.cats.pay=1; }
  });

  const finish = (map)=>Object.values(map).map(o=>{
    const total=rows=>rows.reduce((a,x)=>a+(x.cut?0:tvPaise(x.amt)),0);
    const billed=total(o.due), paid=total(o.paid);
    o.dueT=billed/100;
    o.paidT=paid/100;
    o.bal=(billed-paid)/100;
    if(map===cred) tvSettleCreditor(o);
    else o.openBills=Math.max(0,o.due.filter(x=>!x.cut).length-o.paid.filter(x=>!x.cut).length);
    const al=aliases[o.key]; if(al){ if(al.name) o.name=al.name; if(al.address!==undefined) o.address=al.address; }
    o.area  = tvArea(o.address);
    o.mob   = tvMob(o.key);
    o.last  = o.due.concat(o.paid).reduce((a,x)=>Math.max(a,tvDV(x.date)),0);
    return o;
  }).sort((a,b)=>a.name.localeCompare(b.name,'hi') || b.bal-a.bal);

  /* --- STAFF (attendance से) --- */
  const staff = Array.from(staffNames).filter(Boolean).map(key=>{
    const orig0=(tvArr('sg_staff')||[]).find(n=>tvK(n)===key)||key;
    const sal=tvAlias(key); const orig=(sal&&sal.name)||orig0;
    const paid=(staffPaid[key]||[]);
    const cr=tvJSON(TV_SCRED,{})[key]||{};
    const pf=tvSProf(key);
    const carry=tvN((tvJSON(TV_SCARRY,{})||{})[key]);
    const dueT=paid.filter(x=>!x.cut).reduce((a,x)=>a+x.amt,0);
    /* Credit = fix monthly salary (profile से) — नहीं भरा तो पुराना monthly credit */
    const credT=tvN(pf.salary)>0 ? tvN(pf.salary) : Object.values(cr).reduce((a,x)=>a+tvN(x),0);
    return {key,name:orig,address:(sal&&sal.address!==undefined?sal.address:(pf.address||'mill staff')),due:paid,paid:[],dueT,credT,carry,salary:tvN(pf.salary),
      bal:credT+carry-dueT, mob:(pf.mob||tvMob(key)), area:'MILL', openBills:paid.length, cred:cr};
  }).sort((a,b)=>a.name.localeCompare(b.name));

  TV_CACHE={cred:finish(cred), deb:finish(deb), staff};
  const calls=tvJSON(TV_CMOB,{})||{};
  for(const rows of Object.values(TV_CACHE)) for(const x of rows) x.call=calls[x.key]||x.mob;
  return TV_CACHE;
}
function tvRefresh(){ TV_CACHE=null; }

/* =========================================================
   NAV STATE
========================================================= */
let TVS = {view:'root', sub:'', chip:'all', q:'', area:'', profile:null, mobMode:false};
const TV_TITLES = {
  root:'📊 TALLY VIEW', cd:'📒 C/D', cred:'🟥 CREDITORS', deb:'🟩 DEBTORS',
  other:'🟦 OTHER', kbora:'🧺 KHALI BORA (Cr)', staff:'👷 STAFF (Cr)',
  daal:'🥣 DAAL (Cr)', roast:'🔥 ROAST (Cr)', profile:'👤 PROFILE',
  mk:'🏭 MILL खर्च', mkprod:'📦 PRODUCT', mkgadi:'🚐 गाडी', mkmm:'🔧 MILL MAINTENANCE',
  mkveh:'🚗 गाडी', mkplant:'🏭 PLANT', mkoffice:'🏢 OFFICE', mkitem:'📦 ITEM'
};
function tvBack(){
  const b={cd:'root',cred:'cd',deb:'cd',other:'cd',kbora:'other',staff:'other',daal:'other',roast:'other',
    mk:'root',mkprod:'mk',mkgadi:'mk',mkmm:'mk',mkveh:'mkgadi',mkplant:'mkmm',mkoffice:'mkmm',mkitem:'mkprod'};
  if(TVS.view==='profile'){ TVS.view=TVS.from||'cred'; TVS.profile=null; TVS.payMode=null; }
  else if(TVS.view==='root'){ go('home'); return; }
  else TVS.view = b[TVS.view]||'root';
  TVS.q=''; TVS.area=''; TVS.mobMode=false; TVS.payMode=null; tvRender();
}

/* =========================================================
   RENDER
========================================================= */
function tvHead(title,extra,addBtn){
  return `<div class="tvhead">
    <button class="tvbtn back" id="tv-back">← Back</button>
    <div class="tvtitle" id="tv-title">${title}</div>
    ${addBtn||''}
    <button class="tvbtn print" id="tv-print">🖨️ Print</button>
  </div>${extra||''}`;
}
function tvRender(){
  const el=document.getElementById('tv-body'); if(!el) return;
  const V=TVS.view;
  let html='';
  if(V==='root')        html=tvRoot();
  else if(V==='cd')     html=tvCD();
  else if(V==='cred')   html=tvList('cred');
  else if(V==='deb')    html=tvList('deb');
  else if(V==='other')  html=tvOther();
  else if(V==='kbora'||V==='daal'||V==='roast') html=tvCatList(V);
  else if(V==='staff')  html=tvStaff();
  else if(V==='profile')html=tvProfile();
  else if(V==='mk')     html=tvMK();
  else if(V==='mkprod') html=tvMKProd();
  else if(V==='mkgadi') html=tvMKGadi();
  else if(V==='mkitem') html=tvMKItem();
  else if(V==='mkveh')  html=tvMKVeh();
  else if(V==='mkmm')   html=tvMKMaint();
  else if(V==='mkplant'||V==='mkoffice') html=tvMKPlace(V);
  el.innerHTML=html;
  tvWire(el);
}
function tvWire(el){
  const b=el.querySelector('#tv-back');  if(b) b.addEventListener('click',tvBack);
  const p=el.querySelector('#tv-print'); if(p) p.addEventListener('click',tvPrint);
  const t=el.querySelector('#tv-title'); if(t) t.addEventListener('click',tvTitleTap);
  const pt=el.querySelector('#tv-ptitle'); if(pt) pt.addEventListener('click',tvProfTitleTap);
  const s=el.querySelector('#tv-search');
  if(s){ s.value=TVS.q; s.addEventListener('input',()=>{ TVS.q=s.value; tvRenderRowsOnly(); }); }
  el.querySelectorAll('[data-tvgo]').forEach(x=>x.addEventListener('click',()=>{
    TVS.from=TVS.view; TVS.view=x.dataset.tvgo; TVS.chip='all'; TVS.q=''; TVS.area=''; TVS.mobMode=false; tvRender();
  }));
  el.querySelectorAll('[data-chip]').forEach(x=>x.addEventListener('click',()=>{
    TVS.chip=x.dataset.chip; TVS.area=''; tvRender();
  }));
  el.querySelectorAll('[data-area]').forEach(x=>x.addEventListener('click',()=>{ TVS.area=x.dataset.area; tvRenderRowsOnly(); }));
  el.querySelectorAll('[data-open]').forEach(x=>tvRowTaps(x));
  el.querySelectorAll('[data-mkitem]').forEach(x=>x.addEventListener('click',()=>tvMKEntry(x.dataset.mkitem,x.dataset.mkkind||'product')));
  el.querySelectorAll('[data-mkopen]').forEach(x=>x.addEventListener('click',()=>{ TVS.mkitem=x.dataset.mkopen; TVS.view='mkitem'; tvRender(); }));
  const ma=el.querySelector('#tv-addparty'); if(ma) ma.addEventListener('click',()=>tvManualParty(TVS.view==='deb'?'deb':'cred'));
  const up=el.querySelector('#tv-upload'); if(up) up.addEventListener('click',tvUploadMenu);
  const pb=el.querySelector('#tv-paidmode'); if(pb) tvPaidModeTaps(pb);
  el.querySelectorAll('[data-pay]').forEach(x=>x.addEventListener('click',()=>tvPayEntry(x.dataset.pay)));
  el.querySelectorAll('[data-dueedit]').forEach(x=>tvDueTaps(x));
  el.querySelectorAll('[data-veh]').forEach(x=>x.addEventListener('click',()=>{ TVS.veh=x.dataset.veh; TVS.view='mkveh'; tvRender(); }));
  el.querySelectorAll('[data-scred]').forEach(x=>x.addEventListener('click',e=>{ e.stopPropagation(); tvStaffCredit(x.dataset.scred); }));
}
function tvRenderRowsOnly(){
  const box=document.getElementById('tv-rows'); if(!box){ tvRender(); return; }
  if(!['deb','cred'].includes(TVS.view)){
    const input=document.getElementById('tv-search'), pos=input.selectionStart;
    tvRender(); const next=document.getElementById('tv-search');
    next.focus(); next.setSelectionRange(pos,pos); return;
  }
  box.innerHTML=tvRowsHTML();
  box.querySelector('[data-chip=area]')?.addEventListener('click',()=>{TVS.area=''; tvRenderRowsOnly();});
  box.querySelectorAll('[data-open]').forEach(x=>tvRowTaps(x));
  box.querySelectorAll('[data-area]').forEach(x=>x.addEventListener('click',()=>{ TVS.area=x.dataset.area; tvRenderRowsOnly(); }));
}
/* single tap = खोलो · double tap = limit set (debtor limit-cross में) · mobMode = mobile भरो */
function tvRowTaps(x){
  let tm=null, n=0;
  x.addEventListener('click',ev=>{
    ev.stopPropagation(); n++;
    clearTimeout(tm);
    tm=setTimeout(()=>{
      const key=x.dataset.open, kind=x.dataset.kind||'cred';
      if(n>=2 && kind==='deb'){ tvSetLimitPopup(key); }
      else if(TVS.mobMode){ tvMobPopup(key); }
      else { TVS.from=TVS.view; TVS.profile={key,kind}; TVS.view='profile'; tvRender(); }
      n=0;
    },260);
  });
}
/* title पर 3 बार click → Mobile add mode */
let tvTitleN=0, tvTitleTm=null;
function tvTitleTap(){
  if(TVS.view==='staff'){ tvStaffSetup(); return; }
  if(!['cred','deb','other','kbora','daal','roast'].includes(TVS.view)) return;
  tvTitleN++; clearTimeout(tvTitleTm);
  tvTitleTm=setTimeout(()=>{
    if(tvTitleN>=3){ TVS.mobMode=!TVS.mobMode; toast(TVS.mobMode?'📱 Mobile Add ON — नाम पर click करें':'Mobile Add OFF'); tvRender(); }
    tvTitleN=0;
  },420);
}
/* Profile के ऊपर नाम/पता पर 3 बार click → नाम · पता बदलने का popup (profile वही रहती है, key नहीं बदलती) */
let tvPTn=0, tvPTtm=null;
function tvProfTitleTap(){
  tvPTn++; clearTimeout(tvPTtm);
  tvPTtm=setTimeout(()=>{ if(tvPTn>=3) tvRenameParty(); tvPTn=0; },420);
}
function tvRenameParty(){
  const {key,kind}=TVS.profile||{}; if(!key) return;
  const D=tvBuild(); const p=(kind==='staff'?D.staff:kind==='deb'?D.deb:D.cred).find(x=>x.key===key); if(!p) return;
  popup({ title:'✏️ नाम / पता बदलें',
    body:`<div class="pp-note">इस profile का नाम और पता बदलें — सारा हिसाब (Due / Paid) उसी profile में रहेगा</div>
      <div class="f-row"><label>नाम</label><input type="text" id="tv-rn" value="${tvE(p.name)}"></div>
      <div class="f-row"><label>पता</label><input type="text" id="tv-ra" value="${tvE(p.address||'')}"></div>`,
    foot:`<span></span><div style="display:flex;gap:8px;"><button class="pp-btn cancel" onclick="closePopup()">Cancel</button><button class="pp-btn save" id="tv-rs">✓ Save</button></div>`,
    onOpen(bk){ const n=bk.querySelector('#tv-rn'); n.focus();
      bk.querySelector('#tv-rs').addEventListener('click',()=>{
        const nm=n.value.trim(); if(!nm){ toast('नाम भरें'); return; }
        const ad=bk.querySelector('#tv-ra').value.trim();
        const all=tvJSON(TV_ALIAS,{})||{}; all[key]={name:nm,address:ad}; tvSet(TV_ALIAS,all);
        if(kind==='staff'){ const sp=tvJSON(TV_SPROF,{})||{}; sp[key]=Object.assign({},sp[key]||{},{address:ad}); tvSet(TV_SPROF,sp); }
        try{ if(typeof logChange==='function') logChange({sec:(kind==='deb'?'Debtors':kind==='staff'?'Staff':'Creditors'), what:'नाम/पता बदला', name:p.name, neu:nm, note:ad}); }catch(e){}
        try{ if(typeof sgSyncPush==='function') sgSyncPush(); }catch(e){}
        closePopup(); tvRefresh(); tvRender(); toast('✔ नाम/पता बदल गया');
      });
    }
  });
}
function tvMobPopup(key){
  const D=tvBuild(); const p=[...D.cred,...D.deb,...D.staff].find(x=>x.key===key)||{name:key};
  popup({ title:'📱 Mobile Number',
    body:`<div class="pp-note"><b>${tvE(p.name)}</b>${p.address?' ('+tvE(p.address)+')':''}</div>
      <div class="f-row"><label>📞 Call Wala</label><input type="tel" id="tv-mbc" inputmode="numeric" maxlength="12" value="${tvE((tvJSON(TV_CMOB,{})||{})[key]||'')}" placeholder="AI कॉल का नंबर (ख़ाली = WhatsApp वाला)"></div>
      <div class="f-row"><label>💬 WhatsApp Wala</label><input type="tel" id="tv-mb" inputmode="numeric" maxlength="12" value="${tvE(tvMob(key))}" placeholder="Order / रसीद का नंबर — 10 अंक"></div>
      <div class="pp-note">दोनों नंबर एक ही हों तो सिर्फ़ WhatsApp Wala भर दें</div>`,
    foot:`<span></span><div style="display:flex;gap:8px;"><button class="pp-btn cancel" onclick="closePopup()">Cancel</button><button class="pp-btn save" id="tv-mbs">✓ Save</button></div>`,
    onOpen(bk){ const i=bk.querySelector('#tv-mb'); i.focus();
      bk.querySelector('#tv-mbs').addEventListener('click',()=>{ tvSetMob(key,i.value.trim()); tvSetCallMob(key,bk.querySelector('#tv-mbc').value.trim()); closePopup(); tvRefresh(); tvRender(); try{ if(window.cwAfterMob) window.cwAfterMob(); }catch(e){} toast('Mobile save ✔'); }); }
  });
}

/* ---------- ROOT: दो option ---------- */
function tvRoot(){
  return tvHead(TV_TITLES.root)+`
  <div class="tv2">
    <button class="tvbig cd" data-tvgo="cd"><span class="bi">📒</span><b>C/D</b><small>Creditors &amp; Debtors</small></button>
    <button class="tvbig mk" data-tvgo="mk"><span class="bi">🏭</span><b>Mill खर्च</b><small>Product · गाडी · Maintenance</small></button>
    <button class="tvbig up" id="tv-upload"><span class="bi">📤</span><b>Upload</b><small>PDF Upload D/C · Check</small></button>
  </div>`;
}
/* ---------- C/D ---------- */
function tvCD(){
  const D=tvBuild();
  const cT=D.cred.reduce((a,x)=>a+Math.max(0,x.bal),0), dT=D.deb.reduce((a,x)=>a+Math.max(0,x.bal),0);
  return tvHead(TV_TITLES.cd)+`
  <div class="tv2">
    <button class="tvbig cr" data-tvgo="cred"><span class="bi">🟥</span><b>Creditors</b><small>देना है ₹${tvF(cT)}</small></button>
    <button class="tvbig db" data-tvgo="deb"><span class="bi">🟩</span><b>Debtors</b><small>लेना है ₹${tvF(dT)}</small></button>
    <button class="tvbig ot" data-tvgo="other"><span class="bi">🟦</span><b>Other</b><small>Bora · Staff · Daal · Roast</small></button>
  </div>`;
}
/* ---------- chips + search + rows ---------- */
const TV_CHIPS = {
  cred:[{k:'all',t:'All',i:'📋',c:'c1'},{k:'give',t:'Give Due',i:'💸',c:'c2'},{k:'area',t:'Area',i:'📍',c:'c3'},{k:'d7',t:'7Days End',i:'⏰',c:'c4'}],
  deb :[{k:'all',t:'All',i:'📋',c:'c1'},{k:'due',t:'Due',i:'💰',c:'c2'},{k:'area',t:'Area',i:'📍',c:'c3'},{k:'limit',t:'Limit Cross',i:'🚨',c:'c4'}]
};
function tvList(kind){
  const chips=TV_CHIPS[kind].map(c=>`<button class="tvchip ${c.c} ${TVS.chip===c.k?'on':''}" data-chip="${c.k}"><span>${c.i}</span>${c.t}</button>`).join('');
  const D=tvBuild(); const arr=kind==='cred'?D.cred:D.deb;
  return tvHead(kind==='cred'?TV_TITLES.cred:TV_TITLES.deb,`
    ${TVS.mobMode?'<div class="tvmob">📱 Mobile Add मोड ON — किसी नाम पर click कर के number भरें</div>':''}
    <div class="tvsearch"><span>🔍</span><input id="tv-search" placeholder="नाम, पता, Area या नंबर खोजें"></div>
    <div class="tvchips">${chips}</div>
    <div class="tvcolh"><span class="cn">Sr · नाम (पता)</span><span class="cd">Due</span><span class="cp">Paid</span></div>`,
    `<button class="tvbtn add" id="tv-addparty">➕ नया ${kind==='cred'?'Creditor':'Debtor'}</button>`)
    +`<div id="tv-rows">${tvRowsHTML()}</div>`;
}
/* Creditors list = सारे creditors (Bora · Daal · Roast माल आवत से पहले से इसमें) + Staff (Cr) भी */
function tvCredAll(D){
  const st=(D.staff||[]).map(s=>Object.assign({},s,{isStaff:true, paidT:s.dueT, cats:{staff:1}}));
  return D.cred.concat(st);
}
function tvMatches(x,q){
  const text=tvK([x.name,x.key,x.address,x.area,x.mob,x.call].join(' ')).normalize();
  return tvK(q).normalize().split(' ').every(word=>text.includes(word));
}
function tvFiltered(){
  const kind = TVS.view==='deb' ? 'deb' : 'cred';
  const D=tvBuild(); let arr = (kind==='deb'?D.deb:tvCredAll(D)).slice();
  const q=tvK(TVS.q);
  if(q) arr=arr.filter(x=>tvMatches(x,q));
  if(TVS.chip==='give'||TVS.chip==='due') arr=arr.filter(x=>x.bal>0);
  if(TVS.chip==='limit'){ arr=arr.filter(x=>x.openBills>tvLimit(x.key) && x.bal>0); }
  if(TVS.chip==='d7'){
    arr=arr.filter(x=>!x.isStaff).map(x=>{ const old=x.due.filter(d=>!d.cut&&d.final&&d.remaining>0).map(d=>tvAge(d.date)).sort((a,b)=>b-a)[0]||0;
      return Object.assign({},x,{aged:old}); }).filter(x=>x.aged>=7 && x.bal>0).sort((a,b)=>b.aged-a.aged);
  }
  if(TVS.area) arr=arr.filter(x=>x.area===TVS.area);
  return arr;
}
function tvCredPaidHTML(x){
  const paid=x.paidT>0?'₹'+tvF(x.paidT):'—';
  return paid+(x.bal<0?`<small>Advance ₹${tvF(-x.bal)}</small>`:'');
}
function tvRowsHTML(){
  const kind = TVS.view==='deb' ? 'deb' : 'cred';
  if(TVS.chip==='area' && !TVS.area){
    const arr=tvFiltered();
    const m=Object.create(null); arr.forEach(x=>{ m[x.area]=m[x.area]||{n:0,rs:0}; m[x.area].n++; m[x.area].rs+=Math.max(0,x.bal); });
    const keys=Object.keys(m).sort();
    if(!keys.length) return `<div class="tvempty">— कोई data नहीं —</div>`;
    return `<div class="tvareas">${keys.map((k,i)=>`<button class="tvarea a${i%6}" data-area="${tvE(k)}"><b>${tvE(k)}</b><small>${m[k].n} party · ₹${tvF(m[k].rs)}</small></button>`).join('')}</div>`;
  }
  const arr=tvFiltered();
  const tag=TVS.area?`<div class="tvareatag">${tvE(TVS.area)} <button class="tvx" data-chip="area">×</button></div>`:'';
  if(!arr.length) return tag+`<div class="tvempty">— कोई data नहीं —</div>`;
  return tag
   + arr.map((x,i)=>{
    const lim = kind==='deb' && x.openBills>tvLimit(x.key) && x.bal>0;
    const aged = x.aged||0;
    return `<div class="tvrow ${x.bal>0?'owe':''} ${lim?'lim':''}" data-open="${tvE(x.key)}" data-kind="${x.isStaff?'staff':kind}">
      <div class="tvsr">${i+1}</div>
      <div class="tvnm"><b>${tvE(x.name)}</b>${x.address?`<i>(${tvE(x.address)})</i>`:''}
        <span class="tvmb">${x.mob?'mob- '+tvE(x.mob):'<em>mob- —</em>'}${(x.call&&x.call!==x.mob)?' · 📞 '+tvE(x.call):''}</span>
        <span class="tvtags">${x.isStaff?'<span class="tg o">👷 Staff</span>':''}${(!x.isStaff&&x.cats&&x.cats.bag)?'<span class="tg o">🧺 Bora</span>':''}${(!x.isStaff&&x.cats&&x.cats.daal)?'<span class="tg o">🥣 Daal</span>':''}${(!x.isStaff&&x.cats&&x.cats.roast)?'<span class="tg o">🔥 Roast</span>':''}${x.openBills>0?`<span class="tg b">${x.openBills} receipt</span>`:''}${lim?`<span class="tg r">LIMIT ${tvLimit(x.key)}</span>`:''}${aged>=7?`<span class="tg o">${aged}d</span>`:''}</span></div>
      <div class="tvdue">${x.bal>0?'₹'+tvF(x.bal):'—'}${x.openBills>1?`<small>${x.openBills} receipt बाक़ी</small>`:''}</div>
      <div class="tvpaid">${kind==='cred'?tvCredPaidHTML(x):x.bal<0?'₹'+tvF(-x.bal)+'<small>advance</small>':'—'}</div>
    </div>`;
  }).join('') + `<div class="tvgt">Total Due <b>₹${tvF(arr.reduce((a,x)=>a+Math.max(0,x.bal),0))}</b> · दिया <b class="g">₹${tvF(arr.reduce((a,x)=>a+x.paidT,0))}</b></div>`;
}
function tvSetLimitPopup(key){
  const cur=tvLimit(key); const D=tvBuild(); const p=D.deb.find(x=>x.key===key)||{name:key};
  popup({ title:'🚨 Limit Set — '+tvE(p.name),
    body:`<div class="pp-note">कितने receipt तक <b>Limit Cross</b> में न दिखे — वह number भरें<br>अभी: <b>${cur}</b> receipt</div>
      <div class="f-row"><label>Receipt Limit</label><input type="number" id="tv-lm" inputmode="numeric" value="${cur}"></div>`,
    foot:`<span></span><div style="display:flex;gap:8px;"><button class="pp-btn cancel" onclick="closePopup()">Cancel</button><button class="pp-btn save" id="tv-lms">✓ Set</button></div>`,
    onOpen(bk){ bk.querySelector('#tv-lm').focus();
      bk.querySelector('#tv-lms').addEventListener('click',()=>{ tvSetLimit(key,Math.max(1,parseInt(bk.querySelector('#tv-lm').value)||2)); closePopup(); tvRender(); toast('Limit set ✔'); }); }
  });
}

/* ---------- PROFILE ---------- */
function tvProfile(){
  const {key,kind}=TVS.profile||{};
  const D=tvBuild();
  const p = (kind==='staff'? D.staff : kind==='deb'? D.deb : D.cred).find(x=>x.key===key);
  if(!p) return tvHead('👤 —')+`<div class="tvempty">नहीं मिला</div>`;
  const due=p.due.slice().sort((a,b)=>tvDV(b.date)-tvDV(a.date));
  TVS.dueList=due;
  const paid=p.paid.slice().sort((a,b)=>tvDV(b.date)-tvDV(a.date));
  const dueHTML = due.length? due.map((d,di)=>`<div class="pfl ${d.cut?'cut':''}" ${d.src?`data-dueedit="${di}"`:''} title="बदलने के लिए 2-3 बार click करें">
      <div class="pfa">${(d.oldAmt!==null&&d.oldAmt!==undefined&&d.oldAmt!==d.amt)?`<span class="pfold">₹${tvF(d.oldAmt)}</span> `:''}₹${tvF(d.amt)}${d.final?'':' <em>?</em>'}</div>
      ${kind==='cred'&&!d.cut&&d.amt>0?`<div class="pfs"><span class="tm">Paid ₹${tvF(d.paidAmt)}</span><span class="${d.remaining?'lb':'tm'}">${d.remaining?'Due ₹'+tvF(d.remaining):'पूरा Paid'}</span></div>`:''}
      <div class="pfs">${d.serial?`<span>माल #${tvE(d.serial)}</span>`:''}${d.rno?`<span class="rn">R.No ${tvE(d.rno)}</span>`:''}${d.label?`<span class="lb">${tvE(d.label)}</span>`:''}${d.items?`<span class="lb">${tvE(d.items)}</span>`:''}
        <span class="dt">📅 ${tvE(d.rdate||d.date)}</span>${d.qty?`<span class="qt">${tvF(d.qty)}${tvE(d.unit||'')}${d.rate?' × '+tvE(String(d.rate)):''}</span>`:''}${d.cut?'<span class="ct">✂ CUT</span>':''}${d.ets?`<span class="tm">✏️ ${tvE(d.ets)}${d.edate?' · 📅 '+tvE(d.edate):''}</span>`:''}</div>
    </div>`).join('') : `<div class="pfe">— कुछ नहीं —</div>`;
  const paidHTML = paid.length? paid.map(d=>`<div class="pfl ${d.cut?'cut':''}">
      <div class="pfa g">₹${tvF(d.amt)}</div>
      <div class="pfs">${d.serialRef?`<span class="rn">माल #${tvE(d.serialRef)} · ${tvE(d.billDate)}</span>`:''}<span class="dt">📅 ${tvE(d.date)}</span>${d.ts?`<span class="tm">🕐 ${tvE(d.ts)}</span>`:''}${d.mode?`<span class="lb">${tvE(d.mode)}</span>`:''}${d.item?`<span class="lb">${tvE(d.item)}</span>`:''}${d.cut?'<span class="ct">✂ CUT</span>':''}</div>
    </div>`).join('') : `<div class="pfe">— कुछ नहीं —</div>`;
  const payOn = TVS.payMode===key;
  return `<div class="tvhead">
      <button class="tvbtn back" id="tv-back">← Back</button>
      <div class="tvtitle pf" id="tv-ptitle" title="नाम/पता बदलने के लिए 3 बार click करें"><b>${tvE(p.name)}</b>${p.address?`<i>(${tvE(p.address)})</i>`:''}<span class="pfmob">💬 ${tvE(p.mob||'—')} · 📞 ${tvE(tvCallMob(p.key)||'—')}</span></div>
      ${kind!=='staff'?`<button class="tvbtn ${payOn?'paidon':'paid'}" id="tv-paidmode">${payOn?'🔓 PAID':'💵 PAID'}</button>`:''}
      <button class="tvbtn print" id="tv-print">🖨️ Print</button>
    </div>
    ${payOn?`<div class="tvpaybar">🔓 Paid mode ON — सिर्फ़ <b>${tvE(p.name)}</b> के लिए
      <button class="pb g" data-pay="${tvE(key)}">💵 Paid entry</button></div>`:''}
    <div class="pfsum"><div class="r"><small>${kind==='cred'?'कुल बिल':'Total Due'}</small><b>₹${tvF(p.dueT!==undefined?p.dueT:0)}</b></div>
      <div class="g"><small>Total Paid</small><b>₹${tvF(p.paidT||0)}</b></div>
      <div class="${p.bal>0?'r':'g'}"><small>${p.bal<0?'Advance':kind==='cred'?'Due':'Balance'}</small><b>₹${tvF(Math.abs(p.bal))}</b></div></div>
    <div class="pfgrid">
      <div class="pfcol"><div class="pfh r">💸 DUE</div>${dueHTML}</div>
      <div class="pfline"></div>
      <div class="pfcol"><div class="pfh g">✅ PAID</div>${paidHTML}</div>
    </div>`;
}

/* =========================================================
   ➕ MANUAL Debtor / Creditor entry
========================================================= */
function tvManualParty(kind){
  popup({ title:(kind==='deb'?'🟩 नया Debtor':'🟥 नया Creditor')+' — Manual entry',
    body:`<div class="pp-note">नाम · पता · मोबाइल भरें — <b>Due</b> या <b>Paid</b> में से जो भरना हो भरें (time stamp अपने आप 🕐)</div>
      <div class="f-row"><label>नाम</label><input type="text" id="tv-mn" autocomplete="off"></div>
      <div class="f-row"><label>पता</label><input type="text" id="tv-ma"></div>
      <div class="f-row"><label>Mobile</label><input type="tel" id="tv-mm" inputmode="numeric" maxlength="12"></div>
      <div class="f-row"><label>Due ₹ (${kind==='deb'?'लेना':'देना'})</label><input type="number" id="tv-md" inputmode="decimal" placeholder="0"></div>
      <div class="f-row"><label>Paid ₹ (${kind==='deb'?'मिला':'दिया'})</label><input type="number" id="tv-mp" inputmode="decimal" placeholder="0"></div>
      <div class="f-row"><label>नोट</label><input type="text" id="tv-mno" placeholder="(optional)"></div>`,
    foot:`<span></span><div style="display:flex;gap:8px;"><button class="pp-btn cancel" onclick="closePopup()">Cancel</button><button class="pp-btn save" id="tv-ms">✓ Save</button></div>`,
    onOpen(bk){
      const nm=bk.querySelector('#tv-mn'); nm.focus();
      bk.querySelector('#tv-ms').addEventListener('click',()=>{
        const name=nm.value.trim(); if(!name){ toast('नाम भरें'); return; }
        const rec={kind, name, address:bk.querySelector('#tv-ma').value.trim(), mob:bk.querySelector('#tv-mm').value.trim(),
          due:tvN(bk.querySelector('#tv-md').value), paid:tvN(bk.querySelector('#tv-mp').value),
          note:bk.querySelector('#tv-mno').value.trim(), date:tvToday(), ts:tvNowTS(), t:Date.now()};
        const all=tvArr(TV_MAN); all.push(rec); tvSet(TV_MAN,all);
        if(rec.mob) tvSetMob(tvK(name), rec.mob);
        if(typeof logChange==='function') logChange({sec:(kind==='deb'?'Debtors':'Creditors'), what:'Manual party add', name, neu:(rec.due||rec.paid), note:rec.address});
        closePopup(); tvRefresh(); tvRender(); toast('✔ '+name+' add हो गया');
      });
    }
  });
}

/* =========================================================
   💵 PAID MODE — profile में PAID पर 3 बार click → password
   password = customer के नाम का पहला अक्षर (small/CAPITAL) + अभी का घंटा
========================================================= */
function tvPaidModeTaps(el){
  let n=0,tm=null;
  el.addEventListener('click',()=>{
    n++; clearTimeout(tm);
    tm=setTimeout(()=>{ if(n>=3) tvPaidUnlock(); n=0; },420);
  });
}
function tvPaidUnlock(){
  const {key,kind}=TVS.profile||{}; if(!key) return;
  const D=tvBuild();
  const p=(kind==='staff'?D.staff:kind==='deb'?D.deb:D.cred).find(x=>x.key===key); if(!p) return;
  const first=String(p.name||'').trim().charAt(0);
  const dt=new Date(); let hr12=dt.getHours()%12; if(hr12===0) hr12=12;
  const dd=String(dt.getDate()).padStart(2,'0');
  popup({ title:'🔐 Paid Mode — Password',
    body:`<div class="f-row"><label>Password</label><input type="text" id="tv-pw" autocomplete="off" placeholder="—"></div>
      <div id="tv-pwe" style="display:none;color:#c0392b;font-weight:800;font-size:13px;margin-top:4px;"></div>`,
    foot:`<span></span><div style="display:flex;gap:8px;"><button class="pp-btn cancel" onclick="closePopup()">Cancel</button><button class="pp-btn save" id="tv-pwg">🔓 Open</button></div>`,
    onOpen(bk){
      const i=bk.querySelector('#tv-pw'); i.focus();
      const go=()=>{
        const v=String(i.value||'').trim();
        /* password = नाम का पहला अक्षर (small/CAPITAL) + अभी का घंटा + आज की तारीख़ */
        const ok=[first.toLowerCase(),first.toUpperCase()].some(c=>
          v===c+String(hr12)+dd || v===c+String(hr12).padStart(2,'0')+dd);
        if(!ok){ const e=bk.querySelector('#tv-pwe'); e.style.display='block'; e.textContent='❌ ग़लत password'; return; }
        TVS.payMode=key; closePopup(); tvRender(); toast('🔓 Paid mode ON — '+p.name);
      };
      bk.querySelector('#tv-pwg').addEventListener('click',go);
      i.addEventListener('keydown',ev=>{ if(ev.key==='Enter') go(); });
    }
  });
}
/* Paid entry → notebook: Debtor = जमा नाम खाते · Creditor = नगद नाम खाते */
function tvPayEntry(key){
  const kind=(TVS.profile||{}).kind||'cred';
  const D=tvBuild();
  const p=(kind==='staff'?D.staff:kind==='deb'?D.deb:D.cred).find(x=>x.key===key); if(!p) return;
  const bills=kind==='cred'?p.due.filter(d=>d.serial && d.remaining>0):[];
  const toWhere = kind==='deb' ? 'जमा नाम खाते' : 'नगद नाम खाते';
  popup({ title:'💵 '+tvE(p.name)+' — Paid',
    body:`<div class="pp-note">भरते ही सीधे notebook के <b>${toWhere}</b> में चला जाएगा 🪄<br>
        बाक़ी अभी: <b class="rr">₹${tvF(Math.max(0,p.bal))}</b></div>
      ${bills.length?`<div class="f-row"><label>बिल</label><select id="tv-bill">
        <option value="">पुराना बकाया पहले</option>
        ${bills.map((d,i)=>`<option value="${i}">${tvE(d.date)} · माल #${tvE(d.serial)}${d.rno?' · R.No '+tvE(d.rno):''} · Due ₹${tvF(d.remaining)}</option>`).join('')}
      </select></div>`:''}
      <div class="f-row"><label>Amount ₹</label><input type="number" id="tv-pa" inputmode="decimal" placeholder="0"></div>
      <div class="f-row"><label>Mode</label><select id="tv-pm"><option value="cash">${kind==='deb'?'Cash':'Mill'}</option><option value="online">A/C</option>${kind==='cred'?'<option value="home">Home</option>':''}</select></div>
      <div class="f-row"><label>नोट</label><input type="text" id="tv-pn" placeholder="(optional)"></div>`,
    foot:`<span></span><div style="display:flex;gap:8px;"><button class="pp-btn cancel" onclick="closePopup()">Cancel</button><button class="pp-btn save" id="tv-ps">✓ Paid</button></div>`,
    onOpen(bk){
      const a=bk.querySelector('#tv-pa'); a.focus();
      const select=bk.querySelector('#tv-bill');
      select?.addEventListener('change',()=>{ a.value=bills[select.value]?.remaining ?? ''; });
      bk.querySelector('#tv-ps').addEventListener('click',(ev)=>{
        const btn=ev.currentTarget;
        if(btn.disabled) return;
        const amt=tvPaise(a.value)/100;
        if(!(amt>0 && Number.isFinite(amt))){ toast('Amount भरें'); return; }
        const note=bk.querySelector('#tv-pn').value.trim();
        const mode=bk.querySelector('#tv-pm').value;
        const bill=bills[select?.value];
        const current=(kind==='deb'?tvBuild().deb:tvBuild().cred).find(x=>x.key===key);
        const activeBill=bill && current?.due.find(d=>d.date===bill.date && d.serial===bill.serial);
        if(!current || current.bal!==p.bal || (bill && activeBill?.remaining!==bill.remaining)){
          toast('बकाया बदल गया है। Paid दोबारा खोलें'); return;
        }
        const entry={name:p.name,address:p.address||'',amount:amt,item:note};
        btn.disabled=true;
        try{
          if(kind==='deb') tvPushNB('jama',{...entry,online:mode==='online'?amt:0});
          else tvPushNB('nagad',{...entry,mode,partyKey:p.key,serialRef:bill?.serial||null,billDate:bill?.date});
        }catch(err){
          btn.disabled=false; toast('Payment save नहीं हुआ। डिवाइस की जगह जाँचें।'); return;
        }
        if(typeof logChange==='function') logChange({sec:(kind==='deb'?'Debtors → जमा नाम खाते':'Creditors → नगद नाम खाते'),
          what:'Paid', name:p.name, old:Math.max(0,p.bal), neu:amt, note:note});
        closePopup(); tvRefresh(); tvRender(); toast('✔ '+toWhere+' में ₹'+tvF(amt)+' गया');
      });
    }
  });
}
/* =========================================================
   ✏️ DUE line — 3 बार click → amount बदलें / काटें
   पुराना amount कट कर दिखेगा · time stamp · back-date हो तो date भी
========================================================= */
function tvDueTaps(x){
  let n=0,tm=null;
  x.addEventListener('click',ev=>{
    ev.stopPropagation(); n++; clearTimeout(tm);
    tm=setTimeout(()=>{ if(n>=2) tvDueLineEdit(+x.dataset.dueedit); n=0; },380);
  });
}
/* आज की तारीख़ न हो (back-date में काम कर रहे हैं) तो date भी stamp होगी */
function tvStampDate(){ const d=(typeof DATE!=='undefined'? DATE : tvToday()); return d===tvToday()? '' : d; }
function tvSyncMemDB(date,db){
  try{
    if(typeof CUR_DATE!=='undefined' && CUR_DATE===date && typeof DB!=='undefined'){
      DB=JSON.parse(JSON.stringify(db));
      if(typeof migrate==='function') migrate(DB);
      if(typeof renderAll==='function') renderAll();
    }
  }catch(e){}
}
function tvDueSrc(d){
  if(d.src==='maal'){ const k='sg_nb_'+d.sdate; const db=tvJSON(k,null); if(!db||!Array.isArray(db.maal)) return null;
    /* ⚠️ notebook का in-memory DB (app.js) अगली save() पर पूरी key पुराने data से overwrite कर देता था →
       बदला हुआ amount वापस पुराना हो जाता था। इसलिए save के बाद वही नया object notebook DB में भी डालो। */
    return {get:()=>db.maal[d.sidx], save:()=>{ tvSet(k,db); tvSyncMemDB(d.sdate,db); }}; }
  if(d.src==='arcpt'){ const k='sg_arcpt_'+d.sdate; const a=tvArr(k); if(!a[d.sidx]) return null;
    return {get:()=>a[d.sidx], save:()=>tvSet(k,a)}; }
  if(d.src==='man'){ const a=tvArr(TV_MAN); if(!a[d.sidx]) return null;
    return {get:()=>a[d.sidx], save:()=>tvSet(TV_MAN,a)}; }
  if(d.src==='up'){ const p=tvJSON(d.skey,null); if(!p) return null;
    return {get:()=>p, save:()=>tvSet(d.skey,p)}; }
  return null;
}
function tvDueLineEdit(di){
  const d=(TVS.dueList||[])[di]; if(!d) return;
  const S=tvDueSrc(d); if(!S){ toast('यह entry बदली नहीं जा सकती'); return; }
  const kind=(TVS.profile||{}).kind||'cred';
  const base=(d.oldAmt!==null&&d.oldAmt!==undefined)? d.oldAmt : d.amt;
  popup({ title:'✏️ Due — Amount बदलें / काटें',
    body:`<div class="pp-note">📅 ${tvE(d.rdate||d.date)}${d.rno?' · R.No '+tvE(d.rno):''}<br>
        पहला amount <b>₹${tvF(base)}</b> — बदलेंगे तो पुराना <b>कट कर</b> दिखेगा + time stamp आएगा${tvStampDate()?'<br>⚠️ पिछली तारीख़ में काम हो रहा है — time के साथ <b>date</b> भी दिखेगी':''}</div>
      <div class="f-row"><label>नया Amount ₹</label><input type="number" id="tv-de" inputmode="decimal" value="${tvPaise(d.amt)/100}"></div>`,
    foot:`<span></span><div style="display:flex;gap:8px;">
      <button class="pp-btn cancel" id="tv-dcut">${d.cut?'↩️ वापस लाएँ':'✂ काटें'}</button>
      <button class="pp-btn cancel" onclick="closePopup()">Cancel</button>
      <button class="pp-btn save" id="tv-des">✓ Save</button></div>`,
    onOpen(bk){
      const i=bk.querySelector('#tv-de'); i.focus();
      const stampIt=(o)=>{ o.tvEts=tvNowTS(); const sd=tvStampDate(); if(sd) o.tvEdate=sd; else delete o.tvEdate; };
      bk.querySelector('#tv-dcut').addEventListener('click',()=>{
        const o=S.get(); o.tvCut=!d.cut; stampIt(o); S.save();
        if(typeof logChange==='function') logChange({sec:(kind==='deb'?'Debtors':'Creditors'), what:(o.tvCut?'Due काटा ✂':'Due वापस'), name:(TVS.profile||{}).key||'', old:d.amt, neu:(o.tvCut?0:d.amt)});
        closePopup(); tvRefresh(); tvRender(); toast(o.tvCut?'✂ Due काट दिया':'↩️ वापस आ गया');
      });
      bk.querySelector('#tv-des').addEventListener('click',(ev)=>{
        const btn=ev.currentTarget; if(btn.disabled) return;
        const nw=tvN(i.value); if(nw<0){ toast('सही amount भरें'); return; }
        if(Math.abs(nw-d.amt)<0.01){ toast('कोई बदलाव नहीं'); return; }
        btn.disabled=true;                                  /* double-click से दो बार save न हो */
        const o=S.get();
        if(o.tvAmtOld===undefined||o.tvAmtOld===null) o.tvAmtOld=base;
        if(d.manual) o.due=nw;
        else o.tvAmt=nw;
        stampIt(o); S.save();
        if(typeof logChange==='function') logChange({sec:(kind==='deb'?'Debtors':'Creditors'), what:'Due amount बदला', name:(TVS.profile||{}).key||'', old:d.amt, neu:nw, note:(o.tvEdate?('date '+o.tvEdate):'')});
        closePopup(); tvRefresh(); tvRender(); toast('✔ Due update — हर जगह बदल गया');
      });
    }
  });
}

/* Due बदलना (manual adjust) — record book के change log में save */
function tvDueChange(key){
  const kind=(TVS.profile||{}).kind||'cred';
  const D=tvBuild(); const p=(kind==='deb'?D.deb:D.cred).find(x=>x.key===key); if(!p) return;
  popup({ title:'✏️ '+tvE(p.name)+' — Due बदलें',
    body:`<div class="pp-note">अभी Due: <b>₹${tvF(Math.max(0,p.bal))}</b> — नया Due भरें (फ़र्क़ manual entry बन जाएगा और <b>Change Record</b> में save होगा)</div>
      <div class="f-row"><label>नया Due ₹</label><input type="number" id="tv-dc" inputmode="decimal" value="${Math.max(0,Math.round(p.bal))}"></div>
      <div class="f-row"><label>कारण</label><input type="text" id="tv-dr" placeholder="जैसे rate गलत था"></div>`,
    foot:`<span></span><div style="display:flex;gap:8px;"><button class="pp-btn cancel" onclick="closePopup()">Cancel</button><button class="pp-btn save" id="tv-dcs">✓ Save</button></div>`,
    onOpen(bk){
      bk.querySelector('#tv-dc').focus();
      bk.querySelector('#tv-dcs').addEventListener('click',()=>{
        const nw=tvN(bk.querySelector('#tv-dc').value), old=Math.max(0,p.bal);
        const diff=nw-old; if(Math.abs(diff)<0.01){ toast('कोई बदलाव नहीं'); return; }
        const reason=bk.querySelector('#tv-dr').value.trim();
        const all=tvArr(TV_MAN);
        all.push({kind:(kind==='deb'?'deb':'cred'), name:p.name, address:p.address||'', mob:p.mob||'',
          due: diff>0? diff:0, paid: diff<0? -diff:0, note:'Due बदला — '+(reason||'manual'),
          date:tvToday(), ts:tvNowTS(), t:Date.now(), adj:true});
        tvSet(TV_MAN,all);
        if(typeof logChange==='function') logChange({sec:(kind==='deb'?'Debtors':'Creditors'), what:'Due बदला', name:p.name, old, neu:nw, note:reason});
        closePopup(); tvRefresh(); tvRender(); toast('✔ Due update — Change Record में save');
      });
    }
  });
}
window.tvDueChange=tvDueChange;

/* ---------- OTHER ---------- */
function tvOther(){
  const D=tvBuild();
  const sum=(cat)=>D.cred.filter(x=>x.cats[cat]).reduce((a,x)=>a+Math.max(0,x.bal),0);
  const stT=D.staff.reduce((a,x)=>a+Math.max(0,x.bal),0);
  return tvHead(TV_TITLES.other)+`
  <div class="tv2 four">
    <button class="tvbig kb" data-tvgo="kbora"><span class="bi">🧺</span><b>खाली बोरा (Cr)</b><small>₹${tvF(sum('bag'))}</small></button>
    <button class="tvbig st" data-tvgo="staff"><span class="bi">👷</span><b>Staff (Cr)</b><small>₹${tvF(stT)} · monthly</small></button>
    <button class="tvbig dl" data-tvgo="daal"><span class="bi">🥣</span><b>Daal (Cr)</b><small>₹${tvF(sum('daal'))}</small></button>
    <button class="tvbig ro" data-tvgo="roast"><span class="bi">🔥</span><b>Roast (Cr)</b><small>₹${tvF(sum('roast'))}</small></button>
  </div>`;
}
function tvCatList(v){
  const cat = v==='kbora'?'bag' : v==='daal'?'daal':'roast';
  const D=tvBuild();
  let arr=D.cred.filter(x=>x.cats[cat]);
  const q=tvK(TVS.q); if(q) arr=arr.filter(x=>tvMatches(x,q));
  const rows = arr.length? arr.map((x,i)=>`<div class="tvrow ${x.bal>0?'owe':''}" data-open="${tvE(x.key)}" data-kind="cred">
      <div class="tvsr">${i+1}</div>
      <div class="tvnm"><b>${tvE(x.name)}</b>${x.address?`<i>(${tvE(x.address)})</i>`:''}<span class="tvmb">${x.mob?'mob- '+tvE(x.mob):'<em>mob- —</em>'}</span></div>
      <div class="tvdue">${x.bal>0?'₹'+tvF(x.bal):'—'}</div><div class="tvpaid">${tvCredPaidHTML(x)}</div></div>`).join('')
    : `<div class="tvempty">— माल आवत खाते में entry करें —</div>`;
  return tvHead(TV_TITLES[v],`
    ${TVS.mobMode?'<div class="tvmob">📱 Mobile Add मोड ON</div>':''}
    <div class="tvsearch"><span>🔍</span><input id="tv-search" placeholder="नाम search..."></div>
    <div class="tvcolh"><span class="cn">Sr · नाम (पता)</span><span class="cd">Due</span><span class="cp">Paid</span></div>`)
    +`<div id="tv-rows">${rows}</div>`;
}
/* ---------- STAFF (Cr) ---------- */
function tvStaff(){
  const D=tvBuild();
  let arr=D.staff; const q=tvK(TVS.q); if(q) arr=arr.filter(x=>tvMatches(x,q));
  const mk=(()=>{ const d=new Date(); return `${String(d.getMonth()+1).padStart(2,'0')}-${d.getFullYear()}`; })();
  const rows= arr.length? arr.map((x,i)=>`<div class="tvrow staff ${x.bal<0?'lim':''}" data-open="${tvE(x.key)}" data-kind="staff">
      <div class="tvsr">${i+1}</div>
      <div class="tvnm"><b>${tvE(x.name)}</b><i>(${tvE(x.address||'mill staff')})</i><span class="tvmb">${x.mob?'mob- '+tvE(x.mob):'<em>mob- —</em>'}</span>
        <span class="tvtags">${x.carry>0?`<span class="tg o">carry ₹${tvF(x.carry)}</span>`:''}</span></div>
      <div class="tvdue">₹${tvF(x.dueT)}<small>लिया</small></div>
      <div class="tvpaid">₹${tvF(x.credT)}<small>${x.salary>0?'fix salary':tvE(mk)}</small></div>
    </div>`).join('') : `<div class="tvempty">— Attendance में नाम add करें —</div>`;
  return tvHead(TV_TITLES.staff,`
    ${TVS.mobMode?'<div class="tvmob">📱 Mobile Add मोड ON</div>':''}
    <div class="tvsearch"><span>🔍</span><input id="tv-search" placeholder="staff नाम search..."></div>
    <div class="pp-note tvnote">ऊपर <b>👷 STAFF (Cr)</b> पर click → सब staff का पता · mobile · <b>Fix Monthly Salary</b> भरें · नगद नाम खाते से staff को दिया पैसा/सामान <b>Due</b> में दिखेगा</div>
    <div class="tvcolh"><span class="cn">Sr · नाम (mill staff)</span><span class="cd">Due (लिया)</span><span class="cp">Credit</span></div>`)
    +`<div id="tv-rows">${rows}</div>`;
}
/* 👷 STAFF (Cr) title click → सब staff की list: पता · mobile · fix monthly salary → Save → profile */
function tvStaffSetup(){
  const D=tvBuild(); const arr=D.staff;
  if(!arr.length){ toast('Attendance में staff add करें'); return; }
  const rows=arr.map((x,i)=>{ const pf=tvSProf(x.key);
    return `<div class="sr-prow" style="flex-wrap:wrap;gap:6px;align-items:center;border-bottom:1px dashed #dde;padding:6px 0;" data-sk="${tvE(x.key)}">
      <span class="l" style="min-width:150px;"><b>${i+1}. ${tvE(x.name)}</b></span>
      <input type="text" data-sf="address" placeholder="पता" value="${tvE(pf.address||'')}" style="flex:1;min-width:120px;">
      <input type="tel" data-sf="mob" inputmode="numeric" maxlength="12" placeholder="Mobile" value="${tvE(pf.mob||tvMob(x.key)||'')}" style="width:120px;">
      <input type="number" data-sf="salary" inputmode="decimal" placeholder="Fix Salary ₹/माह" value="${tvN(pf.salary)||''}" style="width:130px;">
    </div>`; }).join('');
  popup({ title:'👷 STAFF — Profile (पता · Mobile · Fix Monthly Salary)',
    body:`<div class="pp-note">हर staff का पता, mobile और <b>fix monthly salary</b> भरें → Save → Staff (Cr) में profile बन जाएगी</div><div class="sr-plist">${rows}</div>`,
    foot:`<span></span><div style="display:flex;gap:8px;"><button class="pp-btn cancel" onclick="closePopup()">Cancel</button><button class="pp-btn save" id="tv-sps">✓ Save</button></div>`,
    onOpen(bk){
      bk.querySelector('#tv-sps').addEventListener('click',()=>{
        const all=tvJSON(TV_SPROF,{})||{};
        bk.querySelectorAll('[data-sk]').forEach(r=>{ const k=r.dataset.sk; const o={};
          r.querySelectorAll('[data-sf]').forEach(i=>{ o[i.dataset.sf]=i.value.trim(); });
          o.salary=tvN(o.salary); all[k]=o; if(o.mob) tvSetMob(k,o.mob); });
        tvSet(TV_SPROF,all);
        try{ if(typeof sgSyncPush==='function') sgSyncPush(); }catch(e){}
        closePopup(); tvRefresh(); tvRender(); toast('👷 Staff profile save ✔');
      });
    }
  });
}
function tvStaffCredit(key){
  const D=tvBuild(); const s=D.staff.find(x=>x.key===key); if(!s) return;
  const d=new Date(); const mk=`${String(d.getMonth()+1).padStart(2,'0')}-${d.getFullYear()}`;
  const cur=tvN((s.cred||{})[mk]);
  popup({ title:'💰 '+tvE(s.name)+' — Monthly Credit',
    body:`<div class="pp-note">महीना <b>${mk}</b> · अब तक लिया <b class="rr">₹${tvF(s.dueT)}</b>${s.carry>0?` · पिछला carry <b>₹${tvF(s.carry)}</b>`:''}</div>
      <div class="f-row"><label>Month Salary ₹</label><input type="number" id="tv-sc" inputmode="decimal" value="${cur||''}" placeholder="जैसे 12000"></div>
      <div class="f-row"><label>बचा (देना)</label><div class="ro" id="tv-scb">₹0</div></div>`,
    foot:`<span></span><div style="display:flex;gap:8px;"><button class="pp-btn cancel" onclick="closePopup()">Cancel</button><button class="pp-btn save" id="tv-scs">✓ हिसाब</button></div>`,
    onOpen(bk){
      const i=bk.querySelector('#tv-sc'), o=bk.querySelector('#tv-scb');
      const upd=()=>{ o.textContent='₹'+tvF(tvN(i.value)+s.carry-s.dueT); }; i.addEventListener('input',upd); upd(); i.focus();
      bk.querySelector('#tv-scs').addEventListener('click',()=>{
        const amt=tvN(i.value); if(amt<=0){ toast('Salary भरें'); return; }
        const all=tvJSON(TV_SCRED,{})||{}; all[key]=all[key]||{}; all[key][mk]=amt; tvSet(TV_SCRED,all);
        const net=amt+s.carry-s.dueT;
        closePopup(); tvRefresh(); tvStaffSettle(key,s.name,net);
      });
    }
  });
}
function tvStaffSettle(key,name,net){
  popup({ title:'🧾 '+tvE(name)+' — बचा ₹'+tvF(net),
    body:`<div class="pp-note">काट कर <b>₹${tvF(net)}</b> निकला — अब क्या करें?</div>
      <div class="print-choice">
        <button id="tv-nx" style="border-color:#f39c12;"><span class="pc-ico">➡️</span>Add Next Month<br><small style="color:#8a94a6">अगले महीने जोड़ें</small></button>
        <button id="tv-tg" style="border-color:#2ecc71;"><span class="pc-ico">💵</span>Total Give<br><small style="color:#8a94a6">नगद नाम खाते में entry</small></button>
      </div>`,
    foot:`<span></span><button class="pp-btn cancel" onclick="closePopup()">बाद में</button>`,
    onOpen(bk){
      bk.querySelector('#tv-nx').addEventListener('click',()=>{
        const c=tvJSON(TV_SCARRY,{})||{}; c[key]=net; tvSet(TV_SCARRY,c);
        closePopup(); tvRefresh(); tvRender(); toast('अगले महीने में जुड़ गया ➡️');
      });
      bk.querySelector('#tv-tg').addEventListener('click',()=>{
        if(net>0) tvPushNagad(name,'mill staff',net,'');
        const c=tvJSON(TV_SCARRY,{})||{}; c[key]=0; tvSet(TV_SCARRY,c);
        closePopup(); tvRefresh(); tvRender(); toast('नगद नाम खाते में ₹'+tvF(net)+' entry हुई ✔');
      });
    }
  });
}

/* =========================================================
   NOTEBOOK में entry डालना (Tally → Notebook sync)
========================================================= */
function tvNowTS(){ return new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit',hour12:true}); }
function tvPushNB(section,rec){
  const d = (typeof DATE!=='undefined'? DATE : tvToday());
  const k='sg_nb_'+d;
  let db=tvJSON(k,null) || {opening:null,rokad:[],jama:[],maal:[],nagad:[],kharch:[],inhome:[],outhome:[],receipts:[],totals:null};
  if(!Array.isArray(db[section])) db[section]=[];
  rec.ts=rec.ts||tvNowTS(); rec.cut=false; rec.fromTally=true;
  if(section==='jama' && !rec.rid) rec.rid='j'+Date.now()+Math.random().toString(36).slice(2,6);   /* WhatsApp receipt dedupe */
  db[section].push(rec);
  if(db.totals && typeof computeTotals==='function') db.totals=computeTotals(db);
  localStorage.setItem(k,JSON.stringify(db));
  tvRefresh();
  tvSyncMemDB(d,db);
  if(section==='nagad') window.waPublishCust?.();
}
function tvPushNagad(name,address,amount,item){ tvPushNB('nagad',{name,address:address||'',amount:tvN(amount),mode:'cash',item:item||'',serialRef:null}); }
function tvPushKharch(name,amount,extra){ tvPushNB('kharch',Object.assign({type:'mill',name,amount:tvN(amount)},extra||{})); }

/* =========================================================
   🏭 MILL खर्च
========================================================= */
function tvKharchAll(){
  const out=[];
  tvDates('sg_nb_').forEach(date=>{ const db=tvNB(date); if(!db) return;
    (db.kharch||[]).forEach((x,i)=>{ if(!x.cut) out.push(Object.assign({date,idx:i},x)); }); });
  return out;
}
/* notebook की हर नगद खर्च entry किस PRODUCT category में जाएगी */
const TV_PROD_FIX = ['Loading','Unloading','भाड़ा (Bhara)','Overtime','बिजली बिल','गाडी खर्च (Daily)','Labour','Mill खर्च'];
/* E-Rikshaw अलग item नहीं बनेगा — भाड़ा (Bhara) में ही जाएगा */
function tvBharaFix(c){ return /e-?rikshaw|ई.?रिक्शा/i.test(String(c||'')) ? 'भाड़ा (Bhara)' : c; }
function tvProdCat(x){
  if(x.mkCat) return tvBharaFix(x.mkCat);
  if(x.type==='labour') return 'Labour';
  if(x.type==='van' || x.mk==='gadi'){ return x.mkSub==='fuel' ? '' : 'गाडी खर्च (Daily)'; }  /* fuel सिर्फ़ गाडी में */
  if(x.mk==='plant'||x.mk==='office') return '';                                              /* Maintenance में */
  if(x.type==='erik') return 'भाड़ा (Bhara)';   /* E-Rikshaw भी भाड़ा में ही */
  if(x.type==='pending') return 'Advance';
  const nm=String(x.name||'').trim();
  if(/e-?rikshaw|ई.?रिक्शा/i.test(nm)) return 'भाड़ा (Bhara)';
  const hit=tvProducts().find(p=>tvK(p)===tvK(nm));
  if(hit) return tvBharaFix(hit);
  if(/loading|लोडिंग|लोडींग/i.test(nm)) return 'Loading';
  if(/unload|अनलोड/i.test(nm)) return 'Unloading';
  if(/भाड़ा|bhara|bhada/i.test(nm)) return 'भाड़ा (Bhara)';
  if(/overtime|ओवरटाइम/i.test(nm)) return 'Overtime';
  if(/बिजली|electric|light bill/i.test(nm)) return 'बिजली बिल';
  return 'Mill खर्च';
}
/* सारे product items — fix + custom + data में मिले नये */
function tvProdItems(){
  const list=TV_PROD_FIX.slice();
  tvProducts().forEach(p=>{ p=tvBharaFix(p); if(!list.includes(p)) list.push(p); });
  tvKharchAll().forEach(x=>{ const c=tvProdCat(x); if(c && !list.includes(c)) list.push(c); });
  return list;
}
function tvProdEntries(item){
  return tvKharchAll().filter(x=>tvProdCat(x)===item).sort((a,b)=>tvDV(b.date)-tvDV(a.date));
}
const TV_PROD_ICON = {'Loading':'🏋️','Unloading':'📤','भाड़ा (Bhara)':'🚚','Overtime':'⏱️','बिजली बिल':'💡',
  'गाडी खर्च (Daily)':'🚐','Labour':'👷','Mill खर्च':'🏭','Advance':'⏳'};

function tvMK(){
  const K=tvKharchAll();
  const pT=K.filter(x=>tvProdCat(x)).reduce((a,x)=>a+tvN(x.amount),0);
  const gT=K.filter(x=>(x.type==='van'||x.mk==='gadi') && x.mkSub==='fuel').reduce((a,x)=>a+tvN(x.amount),0);
  const mT=K.filter(x=>x.mk==='plant'||x.mk==='office').reduce((a,x)=>a+tvN(x.amount),0);
  return tvHead(TV_TITLES.mk)+`
  <div class="tv2">
    <button class="tvbig pr" data-tvgo="mkprod"><span class="bi">📦</span><b>Product</b><small>₹${tvF(pT)} · Loading/बिजली...</small></button>
    <button class="tvbig ga" data-tvgo="mkgadi"><span class="bi">🚐</span><b>गाडी</b><small>₹${tvF(gT)} · सिर्फ़ Fuel</small></button>
    <button class="tvbig mm" data-tvgo="mkmm"><span class="bi">🔧</span><b>Mill Maintenance</b><small>₹${tvF(mT)} · Plant / Office</small></button>
  </div>`;
}
function tvMKProd(){
  const items=tvProdItems();
  let grand=0;
  const cards=items.map((n,i)=>{ const e=tvProdEntries(n); const s=e.reduce((a,x)=>a+tvN(x.amount),0); grand+=s;
    return `<button class="mkc c${i%8}" data-mkopen="${tvE(n)}"><span class="mki">${TV_PROD_ICON[n]||['🏋️','📤','🚚','⏱️','💡','🧰','📦','🔩'][i%8]}</span><b>${tvE(n)}</b><i>₹${tvF(s)}</i><u>${e.length?e.length+' entry':'खाली'}</u></button>`;
  }).join('');
  return tvHead(TV_TITLES.mkprod,`<div class="pp-note tvnote">🖱️ ऊपर <b>PRODUCT</b> title पर <b>3 बार</b> click → नया item add · किसी box पर click → उसका <b>पूरा profile</b> खुलेगा (हर entry date + time के साथ)</div>`,
    `<button class="tvbtn add" id="tv-addnew" data-mkitem="Mill खर्च" data-mkkind="product">➕ नयी entry</button>`)
    +`<div class="mkgrid" id="tv-rows">${cards}</div>
      <div class="tvgt">Product कुल खर्च <b>₹${tvF(grand)}</b></div>`;
}
/* किसी भी product item का पूरा profile */
function tvMKItem(){
  const item=TVS.mkitem||'';
  const list=tvProdEntries(item);
  const tot=list.reduce((a,x)=>a+tvN(x.amount),0);
  const rows=list.length? list.map((x,i)=>`<div class="pfl">
      <div class="pfa">₹${tvF(x.amount)}</div>
      <div class="pfs"><span class="dt">📅 ${tvE(x.date)}</span>${x.ts?`<span class="tm">🕐 ${tvE(x.ts)}</span>`:''}
        <span class="lb">${tvE(x.name||item)}</span>${x.driver?`<span class="lb">${tvE(x.driver)}</span>`:''}${x.vehNo?`<span class="lb">${tvE(x.vehNo)}</span>`:''}${x.fromTally?'<span class="lb">Tally</span>':'<span class="lb">Notebook</span>'}</div>
    </div>`).join('') : `<div class="pfe">— अभी कोई entry नहीं —</div>`;
  return tvHead(`${TV_PROD_ICON[item]||'📦'} ${tvE(item)}`,
    `<div class="pfsum"><div class="r"><small>कुल खर्च</small><b>₹${tvF(tot)}</b></div><div class="g"><small>Entry</small><b>${list.length}</b></div></div>`,
    `<button class="tvbtn add" data-mkitem="${tvE(item)}" data-mkkind="product">➕ नयी entry</button>`)
    +`<div id="tv-rows">${rows}</div>`;
}
function tvMKGadi(){
  const K=tvKharchAll();
  const cards=TV_VEHICLES.map(v=>{
    const f=K.filter(x=>x.vehNo===v.no && x.mkSub==='fuel').reduce((a,x)=>a+tvN(x.amount),0);
    return `<button class="vehc" style="--vc:${v.col}" data-veh="${v.no}">
      <span class="vi">${v.icon}</span><b>${v.no}</b><i>${v.label}</i>
      <div class="vsum"><span class="f">⛽ ₹${tvF(f)}</span></div></button>`;
  }).join('');
  return tvHead(TV_TITLES.mkgadi,`<div class="pp-note tvnote">यहाँ notebook के <b>नगद खर्च → वेन → ⛽ Fuel</b> वाला ही data आता है · गाड़ी खर्च (Daily) <b>Product</b> में है</div>`)
    +`<div class="vehgrid" id="tv-rows">${cards}</div>`;
}
function tvMKVeh(){
  const v=TV_VEHICLES.find(x=>x.no===TVS.veh)||TV_VEHICLES[0];
  const fuel=tvKharchAll().filter(x=>x.vehNo===v.no && x.mkSub==='fuel').sort((a,b)=>tvDV(b.date)-tvDV(a.date));
  const li=a=>a.length? a.map(x=>`<div class="pfl"><div class="pfa">₹${tvF(x.amount)}</div><div class="pfs"><span class="dt">📅 ${tvE(x.date)}</span>${x.ts?`<span class="tm">🕐 ${tvE(x.ts)}</span>`:''}${x.driver?`<span class="lb">${tvE(x.driver)}</span>`:''}${x.note?`<span class="lb">${tvE(x.note)}</span>`:''}</div></div>`).join('') : `<div class="pfe">— कुछ नहीं —</div>`;
  return tvHead(`${v.icon} ${v.no}`,`<div class="vehbar" style="--vc:${v.col}">${v.label} — ⛽ कुल ₹${tvF(fuel.reduce((a,x)=>a+tvN(x.amount),0))}</div>`,
    `<button class="tvbtn add" data-mkitem="${v.no}" data-mkkind="fuel">⛽ Fuel भरें</button>`)
    +`<div id="tv-rows">${li(fuel)}</div>`;
}
function tvMKMaint(){
  const K=tvKharchAll();
  const p=K.filter(x=>x.mk==='plant').reduce((a,x)=>a+tvN(x.amount),0);
  const o=K.filter(x=>x.mk==='office').reduce((a,x)=>a+tvN(x.amount),0);
  return tvHead(TV_TITLES.mkmm)+`<div class="tv2">
    <button class="tvbig pl" data-tvgo="mkplant"><span class="bi">🏭</span><b>Plant</b><small>₹${tvF(p)}</small></button>
    <button class="tvbig of" data-tvgo="mkoffice"><span class="bi">🏢</span><b>Office</b><small>₹${tvF(o)}</small></button>
  </div>`;
}
function tvMKPlace(v){
  const kind = v==='mkplant'?'plant':'office';
  const K=tvKharchAll().filter(x=>x.mk===kind);
  const tot=K.reduce((a,x)=>a+tvN(x.amount),0);
  const rows=K.length? K.slice().reverse().map((x,i)=>`<div class="tvrow"><div class="tvsr">${i+1}</div>
      <div class="tvnm"><b>${tvE(x.name)}</b><span class="tvmb">📅 ${tvE(x.date)} ${x.ts?'· 🕐 '+tvE(x.ts):''}</span></div>
      <div class="tvdue">₹${tvF(x.amount)}</div><div class="tvpaid">—</div></div>`).join('') : `<div class="tvempty">— कोई खर्च नहीं —</div>`;
  return tvHead(TV_TITLES[v],'',`<button class="tvbtn add" data-mkitem="${kind}" data-mkkind="place">➕ नया ${kind==='plant'?'Plant':'Office'} खर्च</button>`)
    +`<div id="tv-rows">${rows}</div><div class="tvgt">${kind==='plant'?'Plant':'Office'} कुल <b>₹${tvF(tot)}</b></div>`;
}
/* अमाउंट भरने का popup — सब जगह एक ही */
function tvMKEntry(item,kind){
  const isVeh = kind==='fuel'||kind==='maint';
  const isPlace = kind==='place';
  const v = isVeh? TV_VEHICLES.find(x=>x.no===item) : null;
  const title = isVeh ? `${v.icon} ${item} — ${kind==='fuel'?'⛽ Fuel':'🔧 Maintenance'}`
              : isPlace ? `${item==='plant'?'🏭 Plant':'🏢 Office'} खर्च`
              : `${TV_PROD_ICON[item]||'📦'} ${item} — अमाउंट`;
  popup({ title,
    body:`<div class="pp-note">भरते ही यह <b>नगद खर्च</b> (notebook) और <b>S.Book</b> में अपने आप चला जाएगा</div>
      <div class="f-row"><label>${isVeh?'नोट / Driver':'खर्च का नाम'}</label><input type="text" id="tv-mkn" placeholder="${isVeh?'(optional)':(isPlace?'जैसे मोटर रिपेयर':'(optional) — '+item)}"></div>
      <div class="f-row"><label>अमाउंट ₹</label><input type="number" id="tv-mka" inputmode="decimal" placeholder="0"></div>`,
    foot:`<span></span><div style="display:flex;gap:8px;"><button class="pp-btn cancel" onclick="closePopup()">Cancel</button><button class="pp-btn save" id="tv-mks">✓ Save</button></div>`,
    onOpen(bk){
      const a=bk.querySelector('#tv-mka'); a.focus();
      bk.querySelector('#tv-mks').addEventListener('click',()=>{
        const amt=tvN(a.value); if(amt<=0){ toast('अमाउंट भरें'); return; }
        const nEl=bk.querySelector('#tv-mkn'); const note=nEl?nEl.value.trim():'';
        if(isVeh){
          tvPushNB('kharch',{type:'van', name:`${item} ${kind==='fuel'?'(Fuel)':'(Maintenance)'}${note?' '+note:''}`,
            amount:amt, vehNo:item, mkSub:kind, mk:'gadi', driver:note});
        }else if(isPlace){
          if(!note){ toast('खर्च का नाम भरें'); return; }
          tvPushKharch(`${item==='plant'?'Plant':'Office'} — ${note}`, amt, {mk:item, mkSub:'maint'});
        }else{
          tvPushKharch(note? `${item} — ${note}` : item, amt, {mk:'product', mkCat:item});
        }
        if(typeof logChange==='function') logChange({sec:'नगद खर्च', what:'नयी entry (Tally)', name:item, neu:amt, note:note});
        closePopup(); tvRefresh(); tvRender(); toast('✔ नगद खर्च में जुड़ गया');
      });
    }
  });
}
/* PRODUCT title 3-tap → नया item */
(function(){
  let n=0,tm=null;
  document.addEventListener('click',e=>{
    const t=e.target.closest('#tv-title'); if(!t) return;
    if(TVS.view!=='mkprod') return;
    n++; clearTimeout(tm);
    tm=setTimeout(()=>{ if(n>=3) tvNewProduct(); n=0; },420);
  });
})();
function tvNewProduct(){
  popup({ title:'➕ नया Product Item',
    body:`<div class="pp-note">यह item यहाँ भी दिखेगा और इसमें भरा अमाउंट <b>नगद खर्च → Mill खर्च</b> में जाएगा</div>
      <div class="f-row"><label>Item नाम</label><input type="text" id="tv-np" placeholder="जैसे पानी बिल"></div>`,
    foot:`<span></span><div style="display:flex;gap:8px;"><button class="pp-btn cancel" onclick="closePopup()">Cancel</button><button class="pp-btn save" id="tv-nps">✓ Add</button></div>`,
    onOpen(bk){ bk.querySelector('#tv-np').focus();
      bk.querySelector('#tv-nps').addEventListener('click',()=>{
        const v=bk.querySelector('#tv-np').value.trim(); if(!v){ toast('नाम भरें'); return; }
        tvAddProduct(v); closePopup(); tvRender(); toast(v+' add ✔');
      }); }
  });
}

/* =========================================================
   📤 UPLOAD — PDF से Creditor/Debtor भरना + Check (compare only)
========================================================= */
const TV_PDFJS_URL   = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
const TV_PDFJS_WORKER= 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
function tvLoadPdfJs(){
  return new Promise((res,rej)=>{
    if(window.pdfjsLib){ res(); return; }
    const s=document.createElement('script'); s.src=TV_PDFJS_URL;
    s.onload=()=>{ try{ window.pdfjsLib.GlobalWorkerOptions.workerSrc=TV_PDFJS_WORKER; }catch(e){} res(); };
    s.onerror=()=>rej(new Error('pdf.js load नहीं हुआ — internet check करें'));
    document.head.appendChild(s);
  });
}
/* PDF → rows (हर line के items x-position के साथ) */
async function tvParsePdfRows(file){
  await tvLoadPdfJs();
  const buf=await file.arrayBuffer();
  const doc=await window.pdfjsLib.getDocument({data:buf}).promise;
  const rows=[];
  for(let p=1;p<=doc.numPages;p++){
    const page=await doc.getPage(p);
    const tc=await page.getTextContent();
    const lines={};
    tc.items.forEach(it=>{
      if(!String(it.str||'').trim()) return;
      const y=Math.round(it.transform[5]);
      let ky=null; for(const k in lines){ if(Math.abs(Number(k)-y)<=3){ ky=k; break; } }
      if(ky===null) ky=String(y);
      (lines[ky]=lines[ky]||[]).push({x:it.transform[4], s:String(it.str)});
    });
    Object.keys(lines).map(Number).sort((a,b)=>b-a).forEach(y=>{
      rows.push(lines[String(y)].sort((a,b)=>a.x-b.x));
    });
  }
  return rows;
}
/* rows → parties [{name, address, debit, credit}] — debit=Due, credit=Paid */
function tvExtractParties(rows){
  const isNum=s=>{ const t=String(s).trim().replace(/[₹\s]/g,''); return /^-?[\d,]+(\.\d+)?$/.test(t) && /\d/.test(t); };
  const num=s=>tvN(String(s).replace(/[₹\s]/g,''));
  const clean=s=>String(s||'').replace(/[|_]+/g,' ').replace(/\s+/g,' ').trim();
  /* header से Debit/Credit/Address column की x-position */
  let dbX=null, crX=null, adX=null;
  rows.forEach(items=>{ items.forEach(it=>{ const t=it.s.toLowerCase();
    if(dbX===null && /(debit|डेबिट|\bdr\.?\b|due)/.test(t)) dbX=it.x;
    if(crX===null && /(credit|क्रेडिट|\bcr\.?\b|paid)/.test(t)) crX=it.x;
    if(adX===null && /(address|पता|\baddr\b|village|गाँव|गांव|place|area)/.test(t)) adX=it.x;
  }); });
  const out={};
  rows.forEach(items=>{
    items=items.slice();
    /* पहला item अगर सिर्फ़ छोटा serial number है तो हटाओ */
    if(items.length>1 && /^\d{1,4}\.?$/.test(items[0].s.trim())) items.shift();
    const nums=items.filter(it=>isNum(it.s));
    const texts=items.filter(it=>!isNum(it.s));
    if(!texts.length || !nums.length) return;
    /* नाम + पता अलग करो — header में Address column मिले तो x से, नहीं तो सबसे बड़े gap से */
    let name='', address='';
    if(adX!==null){
      name   =clean(texts.filter(t=>t.x< adX-15).map(t=>t.s).join(' '));
      address=clean(texts.filter(t=>t.x>=adX-15).map(t=>t.s).join(' '));
      if(!name){ name=address; address=''; }
    } else if(texts.length>1){
      let gi=-1,g=0;
      for(let i=1;i<texts.length;i++){ const gap=texts[i].x-texts[i-1].x; if(gap>g){ g=gap; gi=i; } }
      if(g>40){ name=clean(texts.slice(0,gi).map(t=>t.s).join(' ')); address=clean(texts.slice(gi).map(t=>t.s).join(' ')); }
      else name=clean(texts.map(t=>t.s).join(' '));
    } else name=clean(texts[0].s);
    if(!name) return;
    if(/total|grand|balance|opening|closing|page|debit|credit|amount|particular|statement|ledger|टोटल|कुल|बैलेंस|खाता/i.test(name)) return;
    if(name.replace(/[^A-Za-z\u0900-\u097F]/g,'').length<2) return;
    let debit=0, credit=0;
    if(dbX!==null || crX!==null){
      nums.forEach(n=>{ const dd=(dbX===null)?1e9:Math.abs(n.x-dbX), dc=(crX===null)?1e9:Math.abs(n.x-crX);
        if(dd<=dc) debit+=num(n.s); else credit+=num(n.s); });
    } else if(nums.length>=2){ debit=num(nums[nums.length-2].s); credit=num(nums[nums.length-1].s); }
    else debit=num(nums[0].s);
    if(debit<=0 && credit<=0) return;
    const k=tvK(name);
    if(!out[k]) out[k]={key:k, name, address, debit:0, credit:0};
    if(address && !out[k].address) out[k].address=address;
    out[k].debit+=debit; out[k].credit+=credit;
  });
  return Object.values(out);
}
/* --- Upload menu: दो बटन --- */
function tvUploadMenu(){
  popup({ title:'📤 Upload',
    body:`<div class="tvup2">
      <button class="tvupbtn u1" id="tvup-dc"><span class="ui">📤</span>Upload D/C<small>PDF से Creditor/Debtor भरें</small></button>
      <button class="tvupbtn u2" id="tvup-ck"><span class="ui">🔍</span>Check<small>PDF vs Database मिलान — save नहीं होगा</small></button>
    </div>`,
    foot:`<span></span><button class="pp-btn cancel" onclick="closePopup()">Cancel</button>`,
    onOpen(bk){
      bk.querySelector('#tvup-dc').addEventListener('click',()=>{ closePopup(); tvUploadPick('upload'); });
      bk.querySelector('#tvup-ck').addEventListener('click',()=>{ closePopup(); tvUploadPick('check'); });
    }
  });
}
/* --- Creditor / Debtor चुनो --- */
function tvUploadPick(mode){
  popup({ title:(mode==='upload'?'📤 Upload D/C':'🔍 Check')+' — किसमें?',
    body:`<div class="tvup2">
      <button class="tvupbtn uc" id="tvup-c"><span class="ui">🟥</span>Creditors<small>देना है</small></button>
      <button class="tvupbtn ud" id="tvup-d"><span class="ui">🟩</span>Debtors<small>लेना है</small></button>
    </div>`,
    foot:`<span></span><button class="pp-btn cancel" onclick="closePopup()">Cancel</button>`,
    onOpen(bk){
      bk.querySelector('#tvup-c').addEventListener('click',()=>{ closePopup(); tvUploadFile(mode,'cred'); });
      bk.querySelector('#tvup-d').addEventListener('click',()=>{ closePopup(); tvUploadFile(mode,'deb'); });
    }
  });
}
/* --- file चुनो और parse करो --- */
function tvUploadFile(mode,kind){
  const inp=document.createElement('input'); inp.type='file'; inp.accept='application/pdf,.pdf';
  inp.addEventListener('change',async ()=>{
    const f=inp.files && inp.files[0]; if(!f) return;
    popup({ title:'⏳ PDF पढ़ रहे हैं...', body:`<div class="tvup-load">📄 ${tvE(f.name)}<br>कृपया रुकें...</div>`, foot:'' });
    try{
      const rows=await tvParsePdfRows(f);
      const parties=tvExtractParties(rows);
      closePopup();
      if(!parties.length){ toast('❌ PDF में कोई नाम/amount नहीं मिला'); return; }
      if(mode==='upload') tvUploadPreview(kind,parties,f.name);
      else tvCheckResult(kind,parties,f.name);
    }catch(e){ closePopup(); toast('❌ '+(e.message||'PDF पढ़ने में error')); }
  });
  inp.click();
}
/* --- UPLOAD preview — नाम/पता editable + ✖ delete → final submit पर save --- */
function tvUploadPreview(kind,parties,fname){
  /* offD / offP = उस party का Due / Paid band (save नहीं होगा) · gD / gP = सबके लिए एक साथ band */
  const list=parties.map(p=>Object.assign({del:false,offD:false,offP:false},p));
  const G={d:false,p:false};
  const effD=p=>(G.d||p.offD)?0:p.debit, effP=p=>(G.p||p.offP)?0:p.credit;
  const act=()=>list.filter(p=>!p.del);
  const tD=()=>act().reduce((a,p)=>a+effD(p),0);
  const tC=()=>act().reduce((a,p)=>a+effP(p),0);
  const nA=()=>act().length;
  const BTN=(on,txt,attr)=>`<button ${attr} style="border:none;border-radius:7px;padding:3px 7px;font-weight:800;font-size:11px;cursor:pointer;margin-left:3px;background:${on?'#ecf0f1':'#2ecc71'};color:${on?'#7f8c8d':'#fff'};">${txt}</button>`;
  const head=()=>`<tr><th>Sr</th><th>नाम / पता</th><th>Due</th><th>Paid</th><th></th></tr>`;
  const rowsHTML=()=>list.map((p,i)=>{
    const dOff=G.d||p.offD, pOff=G.p||p.offP;
    return `<tr data-r="${i}" style="${p.del?'opacity:.35;text-decoration:line-through;':''}">
      <td>${i+1}</td>
      <td><input data-nm="${i}" value="${tvE(p.name)}" ${p.del?'disabled':''} style="width:110px;font-size:11.5px;padding:3px 4px;border:1px solid #cbd3e0;border-radius:6px;font-weight:700;">
        <input data-ad="${i}" value="${tvE(p.address||'')}" placeholder="पता" ${p.del?'disabled':''} style="width:90px;font-size:10.5px;padding:2px 4px;border:1px solid #dde4ee;border-radius:6px;margin-top:2px;"></td>
      <td class="n" style="${dOff?'opacity:.4;':''}">${p.debit>0?(dOff?'<s>₹'+tvF(p.debit)+'</s>':'₹'+tvF(p.debit)):'—'}${(p.debit>0&&!p.del&&!G.d)?'<br>'+BTN(p.offD,p.offD?'ON':'OFF',`data-od="${i}"`):''}</td>
      <td class="n" style="${pOff?'opacity:.4;':''}">${p.credit>0?(pOff?'<s>₹'+tvF(p.credit)+'</s>':'₹'+tvF(p.credit)):'—'}${(p.credit>0&&!p.del&&!G.p)?'<br>'+BTN(p.offP,p.offP?'ON':'OFF',`data-op="${i}"`):''}</td>
      <td><button data-del="${i}" style="border:none;background:${p.del?'#2ecc71':'#ffebee'};color:${p.del?'#fff':'#c0392b'};border-radius:7px;padding:3px 8px;font-weight:900;cursor:pointer;">${p.del?'↩':'✖'}</button></td>
    </tr>`; }).join('');
  const sumHTML=()=>`<span>👥 ${nA()} party</span><span>💸 Due ${G.d?'<s>band</s>':'₹'+tvF(tD())}</span><span>✅ Paid ${G.p?'<s>band</s>':'₹'+tvF(tC())}</span>`;
  const gHTML=()=>`<div style="display:flex;gap:8px;flex-wrap:wrap;margin:6px 0;">
      <button id="tvup-gd" style="border:none;border-radius:9px;padding:7px 11px;font-weight:900;font-size:12px;cursor:pointer;color:#fff;background:${G.d?'#7f8c8d':'#e74c3c'};">${G.d?'💸 Due band ✔ (खोलें)':'💸 Due band करें'}</button>
      <button id="tvup-gp" style="border:none;border-radius:9px;padding:7px 11px;font-weight:900;font-size:12px;cursor:pointer;color:#fff;background:${G.p?'#7f8c8d':'#27ae60'};">${G.p?'✅ Paid band ✔ (खोलें)':'✅ Paid band करें'}</button></div>`;
  popup({ title:'📤 '+(kind==='cred'?'🟥 Creditors':'🟩 Debtors')+' — Upload Preview',
    body:`<div class="pp-note">📄 <b>${tvE(fname)}</b> — नाम/पता ठीक कर सकते हैं · ✖ से party हटाएँ · <b>Due / Paid band</b> करने पर वह amount save नहीं होगा, <b>सिर्फ़ नाम + पता</b> save होगा</div>
      <div id="tvup-g">${gHTML()}</div>
      <div class="tvup-sum" id="tvup-sm">${sumHTML()}</div>
      <div style="max-height:44vh;overflow:auto;"><table class="tvup-tbl" id="tvup-tb">${head()}${rowsHTML()}</table></div>`,
    foot:`<span></span><div style="display:flex;gap:8px;"><button class="pp-btn cancel" onclick="closePopup()">Cancel</button><button class="pp-btn save" id="tvup-sv">✓ Final Submit</button></div>`,
    onOpen(bk){
      const redraw=()=>{
        bk.querySelector('#tvup-tb').innerHTML=head()+rowsHTML();
        bk.querySelector('#tvup-sm').innerHTML=sumHTML();
        bk.querySelector('#tvup-g').innerHTML=gHTML();
        wire();
      };
      const wire=()=>{
        bk.querySelectorAll('[data-del]').forEach(b=>b.addEventListener('click',()=>{ const i=+b.dataset.del; list[i].del=!list[i].del; redraw(); }));
        bk.querySelectorAll('[data-od]').forEach(b=>b.addEventListener('click',()=>{ const i=+b.dataset.od; list[i].offD=!list[i].offD; redraw(); }));
        bk.querySelectorAll('[data-op]').forEach(b=>b.addEventListener('click',()=>{ const i=+b.dataset.op; list[i].offP=!list[i].offP; redraw(); }));
        bk.querySelector('#tvup-gd').addEventListener('click',()=>{ G.d=!G.d; redraw(); });
        bk.querySelector('#tvup-gp').addEventListener('click',()=>{ G.p=!G.p; redraw(); });
        bk.querySelectorAll('[data-nm]').forEach(x=>x.addEventListener('input',()=>{ list[+x.dataset.nm].name=x.value; }));
        bk.querySelectorAll('[data-ad]').forEach(x=>x.addEventListener('input',()=>{ list[+x.dataset.ad].address=x.value; }));
      };
      wire();
      bk.querySelector('#tvup-sv').addEventListener('click',(ev)=>{
        const btn=ev.currentTarget; if(btn.disabled) return;
        const fin=list.filter(p=>!p.del && String(p.name).trim());
        if(!fin.length){ toast('कोई party नहीं बची'); return; }
        btn.disabled=true;                                   /* double-click से दो बार save न हो */
        const dt=tvToday(), ts=tvNowTS(), t=Date.now();
        /* हर party की अपनी sg_tvup_ key — database में name-by-name दिखेगा, वहीं से edit भी */
        fin.forEach((p,i)=>{
          tvSet('sg_tvup_'+kind+'_'+tvK(p.name).replace(/[^A-Z0-9\u0900-\u097F]+/g,'_')+'_'+(t+i),
            {kind, name:String(p.name).trim(), address:String(p.address||'').trim(), mob:'',
             due:effD(p), paid:effP(p), note:'PDF Upload — '+fname, date:dt, ts, t:t+i});
        });
        const onlyNA=(G.d&&G.p);
        if(typeof logChange==='function') logChange({sec:(kind==='deb'?'Debtors':'Creditors'), what:'PDF Upload'+(onlyNA?' (सिर्फ़ नाम+पता)':''), name:fname, neu:fin.length+' party', note:'Due ₹'+tvF(fin.reduce((a,p)=>a+effD(p),0))+' · Paid ₹'+tvF(fin.reduce((a,p)=>a+effP(p),0))});
        try{ if(typeof sgSyncPush==='function') sgSyncPush(); }catch(e){}
        closePopup(); tvRefresh(); tvRender(); toast('✔ '+fin.length+' party '+(kind==='cred'?'Creditors':'Debtors')+' में save हो गई');
      });
    }
  });
}
/* --- CHECK — database vs upload मिलान (save नहीं होता) --- */
function tvCheckResult(kind,parties,fname){
  const D=tvBuild(true);
  const dbArr=(kind==='cred'?D.cred:D.deb);
  const dbMap={}; dbArr.forEach(p=>{ dbMap[p.key]=p; });
  /* PDF में नाम+पता एक साथ लिखा होता है → database के नाम+पता से भी match करो */
  const norm=s=>tvK(s).replace(/[^A-Z0-9\u0900-\u097F ]/g,'').replace(/\s+/g,' ').trim();
  const dbFull=dbArr.map(p=>({p, full:norm(p.name+' '+(p.address||'')), nm:norm(p.name)}));
  const findDb=(p)=>{
    if(dbMap[p.key]) return dbMap[p.key];
    const up=norm(p.name+' '+(p.address||'')), upN=norm(p.name);
    let hit=dbFull.find(x=>x.full===up || x.full===upN);
    if(!hit) hit=dbFull.find(x=>x.nm===upN || x.nm===up);
    if(!hit) hit=dbFull.find(x=>x.nm.length>=3 && (up.indexOf(x.nm)===0 || up.startsWith(x.full)));
    if(!hit) hit=dbFull.find(x=>x.nm.length>=3 && (up.includes(x.nm) || x.full.includes(upN)));
    return hit?hit.p:null;
  };
  const seen={};
  let nOK=0,nDiff=0,nNew=0;
  const rows=[];
  parties.forEach(p=>{
    const upBal=p.debit-p.credit;
    const db=findDb(p); if(db) p.key=db.key;
    if(db){ seen[p.key]=1;
      const same=Math.round(db.bal)===Math.round(upBal);
      if(same) nOK++; else nDiff++;
      rows.push({st:same?'ok':'diff', name:p.name,
        dbD:db.dueT||0, dbP:db.paidT||0, dbB:db.bal,
        upD:p.debit, upP:p.credit, upB:upBal});
    } else { nNew++;
      rows.push({st:'new', name:p.name, dbD:null, dbP:null, dbB:null, upD:p.debit, upP:p.credit, upB:upBal});
    }
  });
  const dbOnly=dbArr.filter(p=>!seen[p.key] && Math.round(p.bal)!==0);
  dbOnly.forEach(p=>rows.push({st:'only', name:p.name, dbD:p.dueT||0, dbP:p.paidT||0, dbB:p.bal, upD:null, upP:null, upB:null}));
  const TAG={ok:'<span class="tvup-tag ok">MATCH ✓</span>', diff:'<span class="tvup-tag diff">FARK ✗</span>',
    new:'<span class="tvup-tag new">NEW (upload में)</span>', only:'<span class="tvup-tag only">सिर्फ़ DB में</span>'};
  const F=v=>v===null?'—':'₹'+tvF(v);
  const rowsHTML=rows.map((r,i)=>`<tr class="${r.st}">
    <td>${i+1}</td><td>${tvE(r.name)}<br>${TAG[r.st]}</td>
    <td class="n">${F(r.dbB)}<br><small style="font-weight:500;">D ${F(r.dbD)} · P ${F(r.dbP)}</small></td>
    <td class="n">${F(r.upB)}<br><small style="font-weight:500;">D ${F(r.upD)} · P ${F(r.upP)}</small></td>
    <td class="n">${(r.dbB!==null&&r.upB!==null&&Math.round(r.dbB)!==Math.round(r.upB))?('₹'+tvF(Math.abs(r.upB-r.dbB))+(r.upB>r.dbB?' ⬆ upload ज़्यादा':' ⬇ upload कम')):'—'}</td></tr>`).join('');
  popup({ title:'🔍 Check Result — '+(kind==='cred'?'🟥 Creditors':'🟩 Debtors'),
    body:`<div class="pp-note">📄 <b>${tvE(fname)}</b> vs आपका Database — <b>यह save नहीं होगा</b>, सिर्फ़ मिलान है</div>
      <div class="tvup-sum">
        <span style="background:#e8f5e9;">✓ Match: <b>${nOK}</b></span>
        <span style="background:#ffebee;">✗ फ़र्क: <b>${nDiff}</b></span>
        <span style="background:#fff8e1;">🆕 New (सिर्फ़ upload में): <b>${nNew}</b></span>
        <span style="background:#e3f2fd;">📒 सिर्फ़ Database में: <b>${dbOnly.length}</b></span></div>
      <div style="max-height:52vh;overflow:auto;"><table class="tvup-tbl">
        <tr><th>Sr</th><th>नाम / Result</th><th>📒 Database<br>Balance</th><th>📤 Upload<br>Balance</th><th>फ़र्क</th></tr>${rowsHTML}</table></div>`,
    foot:`<span style="font-size:11px;font-weight:700;color:#7a8aa0;">Database में कुछ नहीं बदला</span><button class="pp-btn cancel" onclick="closePopup()">Close</button>`
  });
}

/* =========================================================
   PRINT
========================================================= */
function tvLedgerPrint(){
  // Print the whole ledger, not a filtered or scrolled subset of the screen.
  const data=tvBuild(true), debtors=TVS.view==='deb';
  const rows=debtors?data.deb:tvCredAll(data);
  const lines=rows.map((x,i)=>`<tr>
    <td>${i+1}</td><td><b>${tvE(x.name)}</b>${x.isStaff?' (Staff)':''}<small>${tvE(x.address||'')}</small></td>
    <td>${tvE(x.mob||'—')}</td><td>${tvE(x.call||'—')}</td>
    <td class="money">${x.bal>0?tvF(x.bal):'—'}</td><td class="money">${!debtors?tvCredPaidHTML(x):x.bal<0?tvF(-x.bal):'—'}</td>
  </tr>`).join('');
  const sum=sign=>tvF(rows.reduce((n,x)=>n+Math.max(0,sign*x.bal),0));
  const paidTotal=tvF(rows.reduce((n,x)=>n+x.paidT,0));
  const html=`<table class="ledger">
    <colgroup><col style="width:6%"><col style="width:34%"><col style="width:16%"><col style="width:16%"><col style="width:14%"><col style="width:14%"></colgroup>
    <thead><tr><th colspan="6">SATYAM FOOD PRODUCT · ${debtors?'Debtors':'Creditors'} · ${tvToday()}</th></tr>
    <tr><th>Sr</th><th>नाम / पता</th><th>WhatsApp</th><th>Mobile / Call</th><th class="money">Due ₹</th><th class="money">${debtors?'Advance ₹':'Paid / Advance'}</th></tr></thead>
    <tbody>${lines}<tr class="sum"><td colspan="4">Total · ${rows.length}</td><td class="money">${sum(1)}</td><td class="money">${debtors?sum(-1):`₹${paidTotal}<small>Advance ₹${sum(-1)}</small>`}</td></tr></tbody></table>`;
  printDocument(html,{landscape:false,paged:true});
}
function tvPrint(){
  if(['deb','cred'].includes(TVS.view)) return tvLedgerPrint();
  const el=document.getElementById('tv-body'); if(!el) return;
  const clone=el.cloneNode(true);
  clone.querySelectorAll('.tvhead,.tvsearch,.tvchips,.tvadd,.vbtns,.tvmob,.tvnote').forEach(x=>x.remove());
  const title = TVS.view==='profile' ? (function(){ const p=TVS.profile; const D=tvBuild();
      const o=(p.kind==='staff'?D.staff:p.kind==='deb'?D.deb:D.cred).find(x=>x.key===p.key)||{};
      return `${o.name||''} ${o.address?'('+o.address+')':''} · WhatsApp: ${o.mob||'—'} · Mobile: ${tvCallMob(p.key)||'—'}`; })() : (TV_TITLES[TVS.view]||'TALLY');
  const html=`<div style="background:#fff;color:#000;padding:10px 12px;font-family:'Poppins','Noto Sans Devanagari',sans-serif;">
    <div style="text-align:center;font-weight:900;font-size:19px;">SATYAM FOOD PRODUCT</div>
    <div style="text-align:center;font-size:12.5px;font-weight:700;margin-bottom:8px;">${tvE(title)} — ${tvE(typeof DATE!=='undefined'?DATE:tvToday())}</div>
    ${clone.innerHTML}</div>`;
  if(typeof printDocument==='function') printDocument(html,{landscape:false,stretch:true,grow:true});
}

/* =========================================================
   HOOK — go('tally')
========================================================= */
/* NOTE: app.js में `let go=...` है — यह script-scope binding है, window.go नहीं।
   इसलिए पहले window.go में hook लगाने से Tally कभी render ही नहीं होता था (खाली screen)।
   अब सीधे उसी `go` binding को wrap करते हैं (orderbook.js की तरह) — safe fallback के साथ। */
function tvOpen(){
  TVS.view='root'; TVS.q=''; TVS.chip='all'; TVS.area=''; TVS.profile=null;
  tvRefresh(); tvRender();
}
(function(){
  /* app.js का go() अब खुद tvOpen() बुलाता है।
     यह सुरक्षा-जाल तब काम आता है जब किसी वजह से वह छूट जाए */
  document.addEventListener('click',e=>{
    const t=e.target.closest('[data-go="tally"]');
    if(t) setTimeout(()=>{ const s=document.getElementById('tally-screen');
      if(s && s.classList.contains('active')){ const b=document.getElementById('tv-body');
        if(b && !b.innerHTML.trim()) tvOpen(); } },0);
  });
})();
window.renderTally=function(){ tvRefresh(); tvRender(); };
window.tvOpen=tvOpen;
window.tvRefresh=tvRefresh;
