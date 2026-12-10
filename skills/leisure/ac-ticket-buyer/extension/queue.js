// Pagina da fila (queue-it). Por EVENTO (MutationObserver), sem polling. Nao guarda senha nem dados pessoais.
(()=>{
  const norm=s=>(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
  let notified=false,timer=null;
  const beep=()=>{try{const c=new (window.AudioContext||window.webkitAudioContext)();c.resume();let t=c.currentTime;for(let i=0;i<8;i++){const o=c.createOscillator(),g=c.createGain();o.frequency.value=i%2?800:1200;g.gain.value=0.4;o.connect(g);g.connect(c.destination);o.start(t);o.stop(t+0.3);t+=0.35}}catch(e){}};
  const send=m=>{try{chrome.runtime.sendMessage(m)}catch(e){}};
  const check=()=>{timer=null;if(notified)return;
    const t=norm(document.body&&document.body.innerText);
    if(/(^|\W)e sua vez/.test(t)){notified=true;beep();
      try{chrome.storage.local.set({releasedAt:Date.now()})}catch(e){}
      send({type:'notify',id:'queue-release',title:'SUA VEZ NA FILA',message:'Fila liberou. A compra inicia sozinha na pagina de venda (se armada).',focus:true})}};
  new MutationObserver(()=>{if(!timer)timer=setTimeout(check,150)}).observe(document.documentElement,{subtree:true,childList:true,characterData:true});
  check();
})();
