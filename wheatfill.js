/* =========================================================
   🌾 WHEAT FILL COMPLETE & MORE
   Print → 🖨️ Print → "Wheat Fill Complete & More"
   - सभी तारीख़ों की Wheat receipt (Wheat Details वाली) — नयी तारीख़ सबसे ऊपर
   - RST वाली receipt में Nett Weight न हो → लाल (FILL वाली नहीं)
   - नाम / पता / RST / Receipt No से खोज
   - अधूरी receipt में RST No, Gross, Tare, Nett, Rate यहीं भरें
========================================================= */
'use strict';
(function(){
  const num=v=>{ const n=parseFloat(v); return isNaN(n)?0:n; };
  const txt=v=>String(v??'').trim();
  let Q='', ONLY=false, ROWS=[];

  function nbOf(date){
    if(date===CUR_DATE) return DB;
    try{ const x=JSON.parse(localStorage.getItem('sg_nb_'+date)); return (x&&Array.isArray(x.maal))?x:null; }catch(e){ return null; }
  }
  const isWheat=m=>m && m.kind!=='simple' && (!m.cat || m.cat==='wheat');

  /* एक row = एक Wheat slip (+ उसकी notebook entry) या बिना slip की notebook entry */
  function mk(date,s,si,m,mi){
    const fill=((s&&s.mode)||(m&&m.kind)||'rst')==='fill';
    const sumW=a=>(Array.isArray(a)?a:[]).reduce((t,x)=>t+num(x),0);
    const nett = fill
      ? (num(s&&s.totalWt)||sumW(s&&s.weights)||num(m&&m.fillTotal)||sumW(m&&m.weights))
      : (num(s&&s.net)||num(s&&s.totalWt)||num(m&&m.nett));
    const rate=num(s&&s.rate)||num(m&&m.rate);
    const name=txt(s&&(s.name||s.nameHi))||txt(m&&m.name)||'—';
    const address=txt(s&&(s.address||s.addressHi))||txt(m&&m.address);
    const no=txt(s&&s.no), serial=txt((s&&s.serial)||(m&&m.serial));
    const rst=txt(s&&s.rst)||txt(m&&m.rst);
    const bags=txt(s&&s.bags)||txt(fill?((m&&m.weights)||[]).length:(m&&m.pic));
    return {date,s,si,m,mi,fill,nett,rate,name,address,no,serial,rst,bags,
      noN:parseInt(no,10)||0,
      cut:!!((s&&s.cancelled)||(m&&m.cut)),
      needNett:!fill && !(nett>0), needRate:!(rate>0),
      amt:(s&&num(s.finalPay)>0)?num(s.finalPay):nett*rate,
      search:[name,s&&s.nameHi,address,s&&s.addressHi,rst,no,serial,date].map(txt).join(' ').toUpperCase()};
  }
  function build(){
    const out=[];
    new Set([...listDates('sg_wrcpt_'),...listDates('sg_nb_')]).forEach(date=>{
      const slips=loadArr(WRC_KEY(date)), nb=nbOf(date), maal=(nb&&nb.maal)||[], used=new Set();
      slips.forEach((s,si)=>{
        const mi=s.serial? maal.findIndex(m=>isWheat(m)&&Number(m.serial)===Number(s.serial)) : -1;
        if(mi>=0) used.add(mi);
        out.push(mk(date,s,si,mi>=0?maal[mi]:null,mi));
      });
      maal.forEach((m,mi)=>{ if(isWheat(m) && !used.has(mi) && txt(m.name)) out.push(mk(date,null,-1,m,mi)); });
    });
    return out.sort((a,b)=>dateSortVal(b.date).localeCompare(dateSortVal(a.date)) || (b.noN-a.noN));
  }
  const pending=r=>!r.cut && (r.needNett||r.needRate);

  function rowHTML(r,i){
    const w=v=>num(v)>0?fmt(num(v)):'—';
    const s=r.s||{}, m=r.m||{};
    const chips=[];
    if(r.serial) chips.push(`<span class="ph-chip">माल #${esc(r.serial)}</span>`);
    chips.push(`<span class="ph-chip">${r.fill?'📦 FILL':'⚖️ RST'}${r.rst?' · '+esc(r.rst):''}</span>`);
    if(r.bags) chips.push(`<span class="ph-chip gold">बोरा — ${esc(r.bags)}</span>`);
    if(r.fill) chips.push(`<span class="ph-chip">Total ${w(r.nett)} kg</span>`);
    else{
      chips.push(`<span class="ph-chip">Gross ${w(txt(s.gross)||m.gross)}</span><span class="ph-chip">Tare ${w(txt(s.tare)||m.tare)}</span>`);
      chips.push(r.needNett?`<span class="wf-miss">Nett Weight बाक़ी</span>`:`<span class="ph-chip">Nett ${w(r.nett)} kg</span>`);
    }
    chips.push(r.needRate?`<span class="wf-miss amber">Rate बाक़ी</span>`:`<span class="ph-chip gold">RATE — ${esc(n2(r.rate))}</span>`);
    if(r.amt>0) chips.push(`<span class="ph-chip gold">₹ ${fmt(r.amt)}</span>`);
    if(!r.s) chips.push(`<span class="ph-tag">Slip print बाक़ी</span>`);
    if(r.cut) chips.push(`<span class="ph-tag">✖ Cancel</span>`);
    const cls=r.cut?' cut':(r.needNett?' red':(r.needRate?' amber':''));
    return `<div class="wf-row${cls}">
      <span class="wf-no" title="Receipt No">${esc(r.no||'—')}</span>
      <div class="ph-info">
        <div class="ph-name">${esc(r.name)}${r.address?` <small>(${esc(r.address)})</small>`:''}</div>
        <div class="ph-part">${chips.join(' ')}</div>
      </div>
      ${pending(r)?`<button class="wf-fill" data-wffill="${i}">✏️ Fill</button>`:''}
      ${r.s?`<button class="wf-eye" data-wfview="${i}" title="पूरा Slip देखें">👁</button>`:''}
    </div>`;
  }
  function render(){
    ROWS=build();
    const pend=ROWS.filter(pending);
    $('#wf-pend').textContent=pend.length;
    $('#wf-only').classList.toggle('on',ONLY);
    const words=Q.trim().toUpperCase().split(/\s+/).filter(Boolean);
    const list=ROWS.filter(r=>(!ONLY||pending(r)) && words.every(x=>r.search.includes(x)));
    $('#wf-sum').innerHTML=`<span>कुल <b>${ROWS.length}</b> receipt</span>
      <span class="r">Nett Weight बाक़ी <b>${pend.filter(r=>r.needNett).length}</b></span>
      <span class="a">Rate बाक़ी <b>${pend.filter(r=>r.needRate).length}</b></span>
      ${words.length||ONLY?`<span>दिख रहे <b>${list.length}</b></span>`:''}`;
    if(!list.length){
      $('#wf-list').innerHTML=phEmpty('🌾',ROWS.length?'कोई receipt नहीं मिली':'अभी कोई Wheat receipt नहीं बनी');
      return;
    }
    let html='', last='';
    list.forEach(r=>{
      if(r.date!==last){
        last=r.date;
        const day=list.filter(x=>x.date===r.date), p=day.filter(pending).length;
        html+=`<div class="wf-day">📅 ${esc(r.date)} <small>${day.length} receipt${p?` · ${p} बाक़ी`:''}</small></div>`;
      }
      html+=rowHTML(r,ROWS.indexOf(r));
    });
    $('#wf-list').innerHTML=html;
  }

  /* Wheat slip जैसा ही हिसाब (wheat-slip.html → calcAll) */
  function recalcSlip(s,kg,rate){
    const std=!!s.stdCut, cutKg=(s.cutKg100===undefined||s.cutKg100===null)?0.5:num(s.cutKg100);
    const unload=(s.unloadPerBag===undefined||s.unloadPerBag===null)?4:num(s.unloadPerBag);
    s.totalWt=kg; s.rate=rate;
    s.wtCutKg=(kg>0&&std)?(kg/100)*cutKg:0;
    s.wtCutRs=s.wtCutKg*rate;
    s.unloadRs=(kg>0&&std)?num(s.bags)*unload:0;
    s.grossAmt=kg*rate;
    const before=Math.max(0,s.grossAmt-s.wtCutRs-s.unloadRs-num(s.bagCut));
    s.cashDisc=Math.min(before,num(s.cashDiscAmt)+before*num(s.cashDiscPct)/100);
    s.finalPay=before-s.cashDisc;
  }

  function openFill(r){
    const s=r.s||{}, m=r.m||{};
    popup({
      title:`🌾 Receipt ${r.no?'#'+esc(r.no):''} — बाक़ी भरें`,
      body:`<div class="pp-note"><b>${esc(r.name)}</b>${r.address?` (${esc(r.address)})`:''} · ${esc(r.date)}${r.serial?` · माल #${esc(r.serial)}`:''}</div>
        ${r.fill?`<div class="f-row"><label>Total KG</label><div class="ro">${fmt(r.nett)} kg (FILL)</div></div>`:`
        <div class="f-row"><label>RST No</label><input type="text" id="wf-rst" value="${esc(r.rst)}"></div>
        <div class="f-row"><label>Gross Weight</label><input type="number" id="wf-gross" inputmode="decimal" step="any" value="${esc(txt(s.gross)||txt(m.gross))}"></div>
        <div class="f-row"><label>Tare Weight</label><input type="number" id="wf-tare" inputmode="decimal" step="any" value="${esc(txt(s.tare)||txt(m.tare))}"></div>
        <div class="f-row"><label>Nett Weight</label><input type="number" id="wf-nett" inputmode="decimal" step="any" value="${r.nett>0?r.nett:''}"></div>`}
        <div class="f-row"><label>Rate</label><input type="number" id="wf-rate" inputmode="decimal" step="any" placeholder="बाद में" value="${r.rate>0?r.rate:''}"></div>
        <div class="f-row"><label>Amount</label><div class="ro" id="wf-amt">—</div></div>`,
      foot:`<span></span><div style="display:flex;gap:8px;"><button class="pp-btn cancel" onclick="closePopup()">Cancel</button><button class="pp-btn save" id="wf-save">✓ Save</button></div>`,
      onOpen(bk){
        const g=id=>bk.querySelector('#'+id);
        const val=id=>{ const el=g(id); if(!el||el.value.trim()==='') return null; const n=parseFloat(el.value); return isNaN(n)?null:n; };
        let typedNett=r.nett>0;
        const upd=()=>{
          if(!r.fill && !typedNett){
            const gr=val('wf-gross'), tr=val('wf-tare');
            g('wf-nett').value=(gr!==null&&tr!==null)?Math.max(0,gr-tr):'';
          }
          const kg=r.fill?r.nett:(val('wf-nett')||0), rt=val('wf-rate')||0;
          const tmp={...s}; recalcSlip(tmp,kg,rt);
          g('wf-amt').textContent=(kg>0&&rt>0)?'₹ '+fmt(r.s?tmp.finalPay:kg*rt):'—';
        };
        bk.querySelectorAll('input').forEach(x=>x.addEventListener('input',e=>{ if(e.target.id==='wf-nett') typedNett=e.target.value.trim()!==''; upd(); }));
        upd();
        g('wf-save').addEventListener('click',()=>{
          const v={rate:val('wf-rate'),rst:r.fill?'':txt(g('wf-rst').value),gross:r.fill?null:val('wf-gross'),tare:r.fill?null:val('wf-tare'),nett:r.fill?r.nett:val('wf-nett')};
          if(v.rate!==null && !(v.rate>0)){ toast('सही Rate भरें'); return; }
          if(!(v.nett>0)) v.nett=0;
          if(r.fill ? !(v.rate>0) : (!(v.nett>0) && !(v.rate>0))){ toast(r.fill?'Rate भरें':'Nett Weight (या Gross + Tare) या Rate भरें'); return; }
          if(!r.fill && v.nett>0 && v.tare===null && v.gross!==null) v.tare=Math.max(0,v.gross-v.nett);
          if(!apply(r,v)){ closePopup(); render(); toast('Receipt बदल गई है — दोबारा खोलें'); return; }
          closePopup(); render(); toast('✔ Receipt भर गई');
        });
      }
    });
  }

  function apply(r,v){
    const key=WRC_KEY(r.date), list=r.s?loadArr(key):null, s=list?list[r.si]:null;
    if(r.s && (!s || txt(s.no)!==r.no || txt(s.serial)!==txt(r.s.serial))) return false;
    const nb=nbOf(r.date), m=(nb&&r.mi>=0)?nb.maal[r.mi]:null;
    if(r.m && (!m || txt(m.serial)!==txt(r.m.serial) || txt(m.name)!==txt(r.m.name))) return false;
    const rate=v.rate!==null?v.rate:r.rate, kg=v.nett>0?v.nett:r.nett, diff=[];
    const note=(l,a,b)=>{ if(txt(a)!==txt(b)) diff.push(`${l}: ${txt(a)||'—'} → ${txt(b)||'—'}`); };
    if(!r.fill){ note('RST',r.rst,v.rst||r.rst); note('Nett',r.nett||'',kg||''); }
    note('Rate',r.rate||'',rate||'');
    if(m){
      if(!r.fill){ if(v.rst) m.rst=v.rst; if(v.gross!==null) m.gross=v.gross; if(v.tare!==null) m.tare=v.tare; if(kg>0) m.nett=kg; }
      if(rate>0) m.rate=rate;
      /* पहले से भरा हुआ बदला तभी edit stamp — खाली भरना edit नहीं */
      if((r.nett>0&&kg!==r.nett)||(r.rate>0&&rate!==r.rate)){ m.edited=true; m.ets=nowTS(); m.edate=r.date!==DATE?DATE:''; }
      if(nb===DB) save(); else localStorage.setItem('sg_nb_'+r.date,JSON.stringify(nb));
    }
    if(s){
      if(!r.fill){
        if(v.rst) s.rst=v.rst;
        if(v.gross!==null) s.gross=String(v.gross);
        if(v.tare!==null) s.tare=String(v.tare);
        if(kg>0) s.net=Number(kg).toFixed(2);
      }
      recalcSlip(s,kg,rate);
      s.filledTs=nowTS(); s.filledDate=DATE;
      localStorage.setItem(key,JSON.stringify(list));
    }
    logChange({sec:'Wheat Fill',what:'Receipt भरी',name:r.name,neu:s?s.finalPay:(kg*rate||''),diff,
      note:(r.no?'Receipt #'+r.no+' · ':'')+r.date});
    window.tvRefresh?.();
    return true;
  }

  document.addEventListener('input',e=>{ if(e.target.id==='wf-q'){ Q=e.target.value; render(); } });
  document.addEventListener('click',e=>{
    if(!e.target.closest('#wheatfill-screen')) return;
    if(e.target.closest('#wf-only')){ ONLY=!ONLY; render(); return; }
    const f=e.target.closest('[data-wffill]'); if(f){ const r=ROWS[+f.dataset.wffill]; if(r) openFill(r); return; }
    const v=e.target.closest('[data-wfview]');
    if(v){ const r=ROWS[+v.dataset.wfview]; if(r&&r.s) openPhViewer('🌾 Wheat Slip — No. '+(r.no||r.serial||''),wheatPreviewHTML(r.s)); }
  });
  window.wfOpen=()=>{ const q=$('#wf-q'); if(q) q.value=Q; render(); };
})();
