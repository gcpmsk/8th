// Shared party lookup for Notebook, receipts, orders and dynamically opened forms.
(() => {
  'use strict';
  const norm = v => String(v ?? '').trim().normalize().toUpperCase().replace(/\s+/g, ' ');
  const read = key => {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  };
  function parties(mode) {
    const map = new Map();
    const mobiles = read('sg_mobiles') || {}, calls = read('sg_call_mobiles') || {};
    const add = (p, key) => {
      const name = String(p.name || p.nameHi || '').trim();
      if (!name) return;
      key ||= norm(name);
      const address = String(p.address || p.addressHi || '').trim();
      const id = norm(name) + '|' + norm(address);
      const old = map.get(id) || {};
      map.set(id, {name, address, nameHi: old.nameHi || p.nameHi, addressHi: old.addressHi || p.addressHi,
        mob: mobiles[key] || old.mob || p.mob || p.phone, call: calls[key] || old.call});
    };
    if (mode === 'staff' || mode === 'ng-name') {
      const profiles = read('sg_staff_profile') || {};
      for (const name of read('sg_staff') || []) add({name,...profiles[norm(name)]});
    }
    if (mode === 'staff') return [...map.values()];
    const driver = mode === 'driver', expense = mode === 'expense';
    if (!driver && !expense) {
      for (const [key, p] of Object.entries(read('sg_tv_alias') || {})) add(p,key);
      for (const p of read('sg_tv_manual') || []) add(p);
    }
    for (const key of Object.keys(localStorage)) {
      if (!/^sg_(nb|ord|arcpt|wrcpt|tvup)_/.test(key)) continue;
      const data = read(key);
      if (!data) continue;
      if (key.startsWith('sg_nb_')) {
        for (const x of data.kharch || []) {
          if (driver) add({name:x.driver});
          else if (expense && x.type === 'mill' || !expense && x.type === 'pending') add(x);
        }
        if (!driver && !expense) for (const section of ['jama','nagad','maal','receipts']) {
          for (const x of data[section] || []) add(x);
        }
      } else if (!expense) {
        for (const x of Array.isArray(data) ? data : [data]) add(driver ? {name:x.driver} : x);
      }
    }
    return [...map.values()];
  }
  window.sgParties = parties;

  // A body-level fixed list avoids clipping in scrolling popups and receipt tables.
  const box = document.createElement('div');
  box.id = 'party-options'; box.setAttribute('role','listbox'); box.hidden = true;
  const style = document.createElement('style');
  style.textContent = `#party-options{position:fixed;z-index:2147483646;background:white;color:#18314b;border:1px solid #bdcada;border-radius:9px;box-shadow:0 6px 22px #19365233;overflow:auto;overscroll-behavior:contain;font:14px/1.45 sans-serif;box-sizing:border-box;text-align:left}
    #party-options [role=option]{padding:10px;cursor:pointer;border-bottom:1px solid #e4eaf0;overflow-wrap:anywhere}
    #party-options [role=option]:hover,#party-options [aria-selected=true]{background:#e6f3ff}
    #party-options small{display:block;color:#44607d;font-size:13px}
    @media print{#party-options{display:none!important}}`;
  document.head.appendChild(style); document.body.appendChild(box);
  const pairs = [['inp-name','inp-address','inp-name-hi','inp-address-hi'],['of-name','of-addr','of-name-hi','of-addr-hi'],
    ['jm-name','jm-addr'],['ml-name','ml-addr'],['ms-name','ms-addr'],['ng-name','ng-addr'],['rc-name','rc-addr'],
    ['kh-e-name','kh-e-addr'],['tv-mn','tv-ma'],['tv-rn','tv-ra'],['kh-p-name'],['sb-txt'],['pd-name'],['st-name'],
    ['inp-driver'],['kh-driver'],['kh-name'],['pf-name'],['tv-mkn']];
  const byId = id => document.getElementById(id);
  function fields(el) {
    if (!(el instanceof HTMLInputElement) || el.readOnly || el.disabled) return;
    if (el.matches('.cc-name,.cc-addr,input[data-ad],input[data-nm]')) {
      const row = el.closest('tr');
      return [row.querySelector('.cc-name,input[data-nm]'),row.querySelector('.cc-addr,input[data-ad]')];
    }
    return pairs.find(ids=>ids.includes(el.id))?.map(byId);
  }
  let active, group, options, hits, selected, choosing = false;
  function hide() {
    active?.setAttribute('aria-expanded','false');
    active?.removeAttribute('aria-activedescendant');
    box.hidden = true; selected = -1;
  }
  function place() {
    if (box.hidden) return;
    if (!active.isConnected) return hide();
    const r = active.getBoundingClientRect(), view = window.visualViewport;
    const x = view?.offsetLeft || 0, y = view?.offsetTop || 0;
    const w = Math.min(Math.max(290,r.width),(view?.width || innerWidth)-12);
    const bottom = y+(view?.height || innerHeight), below = bottom-r.bottom-6;
    const above = below < 110 && r.top-y > below;
    Object.assign(box.style,{width:w+'px',left:Math.max(x+5, Math.min(r.left,x+(view?.width||innerWidth)-w-5))+'px',
      maxHeight:Math.max(0, Math.min(255,above?r.top-y-6:below))+'px'});
    box.style.top = (above?r.top-box.offsetHeight-3:r.bottom+3)+'px';
  }
  function show(e) {
    if (choosing) return;
    const input = e.target, inputs = fields(input);
    if (!inputs) return hide();
    hide();
    if (active !== input || e.type === 'focusin') {
      active = input; group = inputs;
      input.autocomplete = 'off'; input.removeAttribute('list');
      input.setAttribute('role','combobox'); input.setAttribute('aria-controls',box.id);
      const mode = input.id.endsWith('driver') ? 'driver' : input.id==='st-name' ? 'staff' :
        ['kh-name','pf-name'].includes(input.id) ? 'expense' : group[0].id;
      options = parties(mode).map(p=>({...p,search:norm([p.name,p.nameHi,p.address,p.addressHi,p.mob,p.call].join(' '))}));
    }
    const q = norm(input.value);
    if (!q) return;
    const words = q.split(' ');
    hits = options.filter(p=>words.every(word=>p.search.includes(word)))
      .sort((a,b)=>Number(b.search.startsWith(q))-Number(a.search.startsWith(q))).slice(0,40);
    if (!hits.length) return;
    box.replaceChildren();
    hits.forEach((p,i)=>{
      const row = document.createElement('div'); row.setAttribute('role','option'); row.dataset.i=i; row.id='party-option-'+i;
      const label = document.createElement('b'); label.textContent = p.name;
      row.append(label, p.address ? ' · '+p.address : '');
      const detail = document.createElement('small');
      detail.textContent = [p.nameHi,p.addressHi,p.mob,p.call!==p.mob?p.call:''].filter(Boolean).join(' · ');
      row.append(detail); box.append(row);
    });
    input.setAttribute('aria-expanded','true'); box.hidden=false; box.scrollTop=0; place();
  }
  function pick(i) {
    const p=hits[i], [name,addr,nh,ah]=group;
    if (!p || !active.isConnected) return;
    const addressOnly = (active===addr || active===ah) && name.value.trim() && norm(name.value)!==norm(p.name);
    hide(); choosing=true;
    try {
      if (!addressOnly) name.value=p.name;
      if (addr) addr.value=p.address;
      if (name.id==='tv-mn' && !addressOnly) byId('tv-mm').value=p.mob||'';
      for (const field of [addressOnly?null:name,addr]) {
        if (!field) continue;
        field.dispatchEvent(new Event('input',{bubbles:true}));
        field.dispatchEvent(new Event('change',{bubbles:true}));
      }
      if (nh && !addressOnly && p.nameHi) nh.value=p.nameHi;
      if (ah && p.addressHi) ah.value=p.addressHi;
      if(name.id==='inp-name') window.sgReceiptPicked?.(p,addressOnly);
    } finally { choosing=false; }
  }
  document.addEventListener('input',show);
  document.addEventListener('focusin',show);
  document.addEventListener('focusout',e=>{if(e.target===active) hide();});
  document.addEventListener('pointerdown',e=>{if(e.target!==active && !box.contains(e.target)) hide();});
  box.addEventListener('pointerdown',e=>e.preventDefault());
  box.addEventListener('click',e=>{const row=e.target.closest('[data-i]'); if(row) pick(+row.dataset.i);});
  document.addEventListener('keydown',e=>{
    if (box.hidden || e.target!==active || e.isComposing) return;
    if (e.key==='Escape') hide();
    else if (e.key==='Enter') pick(Math.max(0,selected));
    else if (e.key==='ArrowUp' || e.key==='ArrowDown') {
      selected = (selected+(e.key==='ArrowDown'?1:-1)+hits.length)%hits.length;
      Array.from(box.children).forEach((row,i)=>row.setAttribute('aria-selected',String(i===selected)));
      active.setAttribute('aria-activedescendant',box.children[selected].id);
      box.children[selected].scrollIntoView({block:'nearest'});
    } else return;
    e.preventDefault(); e.stopPropagation();
  },true);
  document.addEventListener('scroll',place,true); window.addEventListener('resize',place);
  window.visualViewport?.addEventListener('resize',place);
  window.visualViewport?.addEventListener('scroll',place);
})();
