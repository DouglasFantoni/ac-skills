// Pagina de venda. Se ARMADA para este evento (slug) e dentro do prazo, reivindica (atomico, via service worker) e roda __buy.
// Roda em mundo isolado: window.__buy aqui e a copia da extensao, nao a da pagina do javascript_tool.
(async()=>{
  const m=location.pathname.match(/^\/event\/([^/?#]+)/);if(!m)return;
  const slug=m[1];
  const send=o=>new Promise(r=>{try{chrome.runtime.sendMessage(o,x=>r(x||{}))}catch(e){r({})}});
  const st=await chrome.storage.local.get(['armed','slug']);
  if(!st.armed||(st.slug&&st.slug!==slug))return;
  if(document.documentElement.dataset.acBuying&&document.documentElement.dataset.acBuying!=='free')return;
  const c=await send({type:'claim',slug});if(!c.ok)return;
  const t0=Date.now();let r;
  try{
    for(let i=0;i<3;i++){                       // layout pode demorar a hidratar: ate 3 tentativas
      r=await window.__buy({plan:c.plan||window.__plan,address:c.address||{}});
      if(r.terminal||r.ok)break;
      if(r.reason&&!/layout desconhecido/.test(r.reason))break;
    }
  }catch(e){r={ok:false,terminal:false,err:String(e)}}
  const done=Date.now(),s2=await chrome.storage.local.get(['releasedAt']);
  const run={ok:r.ok,verified:r.verified,problems:r.problems||[],planned:r.planned||null,summary:r.summary||null,total:r.total||null,layout:r.layout||null,timer:r.timer||null,
    err:r.err||r.reason||null,tried:r.tried||[],ms_script:done-t0,ms_since_release:s2.releasedAt?done-s2.releasedAt:null,at:new Date(done).toISOString()};
  await chrome.storage.local.set({lastRun:run});
  await send({type:'done',terminal:!!r.terminal});
  const resumo=(r.summary||[]).slice(0,4).join(' | ');
  try{chrome.runtime.sendMessage({type:'notify',id:'sale-result',focus:true,
    title:r.ok?(r.verified===false?'PAGAMENTO - CONFIRA O RESUMO':'PAGAMENTO - preencha o cartao'):'ASSUMA: compra nao concluida',
    message:r.ok||r.timer?('Reserva '+(r.timer||'?')+' | '+(resumo||'sem resumo')+(r.problems&&r.problems.length?' | PROBLEMA: '+r.problems[0]:'')+(run.ms_since_release!=null?' | '+Math.round(run.ms_since_release/1000)+'s apos liberar':'')):(run.err||'falha')})}catch(e){}
})();
