// The Pages Function validates the owner; no persistent credential in JavaScript.
(() => {
  const form = document.getElementById('login-form');
  const error = document.getElementById('login-err');
  const submit = form.querySelector('button');
  const message = text => { error.textContent=text; error.style.display='block'; };
  async function session(data) {
    const response = await fetch('/api/login', data ? {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)
    } : {cache:'no-store'});
    if(response.status===503) throw new Error('Cloudflare में Login Secrets जोड़ें और दोबारा deploy करें।');
    if(response.status===401) return false;
    if(!response.ok || !(await response.json()).ok) throw new Error('Login service उपलब्ध नहीं है।');
    return true;
  }
  async function start(data) {
    submit.disabled=true;
    error.style.display='none';
    let signedIn=false;
    try {
      if(!await session(data)) {
        if(data) message('गलत Phone या Password!');
        return;
      }
      signedIn=true;
      form.reset();
      // Preserve classic script order: load the Postgres snapshot before building any ledger.
      for (const src of document.getElementById('app-scripts').content.querySelectorAll('script')) {
        await new Promise((resolve,reject)=>{
          const script=document.createElement('script'); script.src=src.getAttribute('src');
          script.onload=resolve; script.onerror=reject; document.body.appendChild(script);
        });
      }
      if(typeof window.sgStart!=='function') throw new Error('App initialization failed');
      window.sgStart();
    } catch(err) {
      if(!signedIn) {
        message(err.message || 'Login नहीं हुआ। कनेक्शन जाँचकर पेज reload करें।');
        return;
      }
      // Never evaluate partially loaded classic scripts twice in one document.
      console.error('App startup failed', err);
      message('Login हो गया, लेकिन ऐप लोड नहीं हुआ। दोबारा खोलें।');
      form.elements.phone.disabled=form.elements.password.disabled=true;
      submit.type='button'; submit.textContent='ऐप दोबारा खोलें';
      submit.onclick=()=>{
        const url=new URL(location.href);
        url.searchParams.set('refresh',Date.now());
        location.replace(url.href);
      };
    }
    finally { submit.disabled=false; }
  }
  form.addEventListener('submit', e=>{
    e.preventDefault();
    if(!submit.disabled) start({phone:form.elements.phone.value,password:form.elements.password.value});
  });
  document.getElementById('logout').addEventListener('click',async()=>{
    try {
      if(await session({logout:true})) location.replace('/');
    } catch { window.alert('Logout नहीं हुआ। कनेक्शन जाँचें।'); }
  });
  window.addEventListener('pageshow',e=>{if(e.persisted) location.reload();});
  start();
})();
