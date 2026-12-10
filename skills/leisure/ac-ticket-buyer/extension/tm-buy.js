// Ticketmaster BR - compra ate o PAGAMENTO (reserva 05:00). v4, 09/12/2026.
// Nunca paga, nunca digita cartao, nunca CPF/documento. Cartao e beneficio da meia sao do usuario.
// STATUS: testado so em DOM simulado (jsdom). Nao testado na pagina real desta versao.
//
// Uso (javascript_tool, em qualquer pagina www.ticketmaster.com.br da venda):
//   (0,eval)(localStorage.tm_code)                       // codigo guardado uma vez: localStorage.tm_code = <este arquivo>
//   window.__start({plan:window.__plan,address:ADDR})    // fire-and-forget: retorna na hora
//   document.documentElement.dataset.acResult            // le o progresso/resultado (JSON); repita a cada ~3 s
//   (ou) JSON.stringify(await window.__buy({plan,address,maxTotal}))  // so se o fluxo couber em ~40 s (sem meia)
// Nao devolver location.href (o filtro do Chrome bloqueia URL com query string). O javascript_tool morre em ~45 s.
//
// MUNDOS: a extensao roda em mundo isolado e este arquivo tem uma copia la; o javascript_tool roda no mundo da pagina.
// Os dois NAO se enxergam, mas dividem o DOM. Trava de execucao unica: documentElement.dataset.acBuying.
// Se a extensao estiver ARMADA, nao chame __buy/__start manualmente.
//
// plan = [{label, dates:['01/01','02/01'] (ordem de preferencia; obrigatorio se a pagina tiver varias datas),
//          sector:'cadeira superior' (igualdade exata, sem acento/caixa), items:[{t:'meia-entrada',n:1},{t:'inteira',n:1}]}, ...]
//   Percorrido em ordem; opcao sem data/setor/tipo disponivel -> proxima. Plano padrao: so inteiras.
// address = {nome,sobrenome,cep,estado,cidade,bairro,rua,numero,apto}. So usado se o checkout mostrar o formulario;
//   sem endereco, o script para em vermelho e espera o usuario preencher.
//
// Layouts vistos: MAPA (uma data; "Ver ingressos" -> button.sectorOption -> linhas +/-) e
//   LISTA (varias datas; button.pk-fest-head expande; aria-label "Adicionar um a <Tipo> em <Setor>"; "Comprar agora").
//   ARMADILHA REAL (09/12): na LISTA os aria-label se repetem em TODAS as datas; sempre buscar dentro do container da data.
//
// HUD (#__hud): verde = andando; vermelho apos 500 ms parado em um passo = usuario pode assumir.
(()=>{
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const low=s=>(s||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/\s+/g,' ').trim();
const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const vis=e=>{if(!e||e.disabled||e.getAttribute('aria-disabled')==='true')return false;
  if(e.offsetParent!==null||(e.getClientRects&&e.getClientRects().length))return true;
  try{return getComputedStyle(e).position==='fixed'&&getComputedStyle(e).display!=='none'}catch(x){return false}};
const lab=e=>low(e.getAttribute('aria-label')||e.innerText||'');
const body=()=>low(document.body.innerText);
const D=document.documentElement;

function hud(text,bad){let h=document.getElementById('__hud');if(!h){h=document.createElement('div');h.id='__hud';
  h.style.cssText='position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:2147483647;padding:6px 14px;font:700 13px system-ui;color:#fff;border-radius:0 0 8px 8px;box-shadow:0 2px 8px #0006;pointer-events:none';document.body.appendChild(h)}
  h.style.background=bad?'#c00':'#0a7a2f';h.textContent=text}

async function waitFor(fn,ms,name){const s=performance.now();let warned=false;
  while(performance.now()-s<ms){let v;try{v=fn()}catch(e){}if(v){hud('OK: '+name,false);return v}
    if(!warned&&performance.now()-s>500){warned=true;hud('AGUARDANDO: '+name+' (assuma se quiser)',true)}await sleep(40)}
  hud('FALHOU: '+name+' - ASSUMA',true);throw new Error('timeout:'+name)}
async function soft(fn,ms){const s=performance.now();while(performance.now()-s<ms){try{if(fn())return true}catch(e){}await sleep(40)}return false}

const btn=re=>[...document.querySelectorAll('button,[role=button]')].filter(vis).find(b=>re.test(lab(b))||re.test(low(b.innerText)));
const cont=()=>btn(/^\s*continuar\s*$/);
const vi=id=>[...document.querySelectorAll('input[name="'+id+'"],input#'+id+',select[name="'+id+'"],select#'+id)].find(vis); // ids duplicados: sempre o visivel
const timerRe=/reserva\s*\d+:\d+/;

function setStatus(o){try{D.dataset.acResult=JSON.stringify(o)}catch(e){}}

// ---------- quantidade ----------
function qtyOf(plus){const row=plus.parentElement;if(!row)return null;
  for(const c of row.querySelectorAll('*')){if(c.children.length===0&&c.tagName!=='BUTTON'&&!c.closest('button')&&/^\d+$/.test((c.textContent||'').trim()))return +c.textContent.trim()}
  return null}
async function clickN(plus,n){const q0=qtyOf(plus);
  if(q0===null){for(let i=0;i<n;i++){plus.click();await sleep(60)}return true}      // contador ilegivel: exatamente n cliques; a conferencia final decide
  for(let i=0;i<n+2;i++){const q=qtyOf(plus);if(q===n)return true;if(q>n)return false;plus.click();await sleep(60)}
  return qtyOf(plus)===n}

// ---------- layout MAPA ----------
function boxText(b,all){let cur=b;while(cur.parentElement&&cur.parentElement!==document.body&&all.filter(x=>cur.parentElement.contains(x)).length===1)cur=cur.parentElement;return low(cur.innerText)}
async function buyMap(opt,ctx){
  if(!document.querySelector('button.sectorOption')){
    const all=await waitFor(()=>{const o=[...document.querySelectorAll('button')].filter(b=>vis(b)&&/ver ingressos|comprar ingressos/.test(lab(b)));return o.length?o:null},8000,'abrir seletor');
    let pick=null;
    if(all.length===1)pick=all[0];
    else{if(!(opt.dates||[]).length)return{skip:'varias datas e plano sem datas'};
      for(const d of opt.dates){pick=all.find(b=>boxText(b,all).includes(d));if(pick){ctx.date=d;break}}
      if(!pick)return{skip:'data nao encontrada: '+opt.dates.join(',')}}
    pick.click();ctx.mark('open')}
  const sec=low(opt.sector);
  const opts=await waitFor(()=>{const o=[...document.querySelectorAll('button.sectorOption,[class*=sectorOption]')].filter(vis);return o.length?o:null},8000,'setores');
  const pick=opts.find(o=>low(o.innerText.split('\n')[0])===sec&&!/esgotad|indispon/.test(low(o.innerText)));
  if(!pick)return{skip:'setor indisponivel',available:opts.map(o=>o.innerText.split('\n')[0].slice(0,30))};
  pick.click();ctx.mark('sector');
  for(const it of opt.items){const re=new RegExp('^adicionar um a '+esc(low(it.t))+' em ');
    const plus=await waitFor(()=>[...document.querySelectorAll('[aria-label^="Adicionar um a"]')].filter(vis).find(e=>re.test(lab(e))&&lab(e).includes(sec)),3000,'+ '+it.t).catch(()=>null);
    if(!plus){cleanMap();return{skip:'tipo indisponivel: '+it.t}}
    if(!(await clickN(plus,it.n))){cleanMap();return{skip:'quantidade nao confere: '+it.t}}}
  ctx.mark('qty');(await waitFor(cont,5000,'continuar 1')).click();ctx.mark('cont1');
  await waitFor(()=>/sua selecao/.test(body()),5000,'sua selecao');(await waitFor(cont,5000,'continuar 2')).click();ctx.mark('cont2');
  return{ok:true}}
function cleanMap(){const c=document.getElementById('clean_selection');c&&c.click();const b=document.getElementById('map_back_button');b&&b.click()}

// ---------- layout LISTA ----------
function dateBox(head){const heads=[...document.querySelectorAll('button.pk-fest-head')];let n=head;
  while(n&&n!==document.body){n=n.parentElement;if(!n)break;const hs=heads.filter(h=>n.contains(h));
    if(hs.length===1&&n.querySelector('[aria-label^="Adicionar um a"]'))return n;if(hs.length>1)break}return null}
async function buyList(opt,ctx){
  const heads=[...document.querySelectorAll('button.pk-fest-head')];const tried=[];
  for(const d of (opt.dates||[])){
    const head=heads.find(h=>low(h.innerText).includes(d));if(!head){tried.push(d+':sem data');continue}
    if(head.getAttribute('aria-expanded')!=='true'||!dateBox(head)){head.click();ctx.mark('date '+d)}
    const box=await waitFor(()=>dateBox(head),4000,'abrir data '+d).catch(()=>null);if(!box){tried.push(d+':sem container');continue}
    const done=[];let ok=true;
    for(const it of opt.items){const re=new RegExp('^adicionar um a '+esc(low(it.t))+' em '+esc(low(opt.sector))+'$');
      const plus=[...box.querySelectorAll('[aria-label^="Adicionar um a"]')].find(e=>re.test(lab(e))&&!e.disabled&&e.getAttribute('aria-disabled')!=='true');
      if(!plus||!(await clickN(plus,it.n))){ok=false;break}done.push(it)}
    if(!ok){for(const it of done){const re=new RegExp('^remover um de '+esc(low(it.t))+' em '+esc(low(opt.sector))+'$');
        const m=[...box.querySelectorAll('[aria-label^="Remover um de"]')].find(e=>re.test(lab(e)));for(let i=0;m&&i<it.n;i++){m.click();await sleep(60)}}
      tried.push(d+':sem '+opt.sector+'/'+opt.items.map(i=>i.t).join('+'));continue}
    ctx.mark('qty');
    const go=await waitFor(()=>[...box.querySelectorAll('button')].find(b=>vis(b)&&/comprar agora/.test(lab(b)))||btn(/comprar agora/),5000,'comprar agora');
    go.click();ctx.mark('buy-now');ctx.date=d;return{ok:true}}
  return{skip:'nenhuma data com '+opt.sector,tried}}

// ---------- endereco (so se o checkout mostrar o formulario) ----------
function setv(el,v){if(v==null||v==='')return;const proto=el.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto,'value').set.call(el,String(v));['input','change','focusout','blur'].forEach(t=>el.dispatchEvent(new Event(t,{bubbles:true})))}
async function fillAddress(a,ctx){
  if(!a||!a.cep){hud('ENDERECO: preencha e clique Continuar (eu retomo)',true);await waitFor(()=>!vi('firstName'),180000,'voce preencher o endereco');ctx.mark('addr-manual');return}
  const z=vi('zipCode')||vi('zipcode');z.focus();setv(z,a.cep);
  await soft(()=>(vi('city')||{}).value,1200);                       // busca de CEP preenche e sobrescreve; so espera um pouco
  for(const [id,v] of [['province',a.estado],['city',a.cidade],['neighborhood',a.bairro],['street',a.rua]]){const e=vi(id);if(e&&!e.value)setv(e,v)}
  for(const [id,v] of [['streetNumber',a.numero],['number',a.numero],['addressLine2',a.apto],['firstName',a.nome],['lastName',a.sobrenome]]){const e=vi(id);if(e){e.focus();setv(e,v)}}
  await sleep(120);(await waitFor(()=>btn(/^\s*(continuar|salvar endereco)\s*$/),4000,'botao endereco')).click();ctx.mark('addr')}

// ---------- termos -> endereco -> seguro -> pagamento ----------
async function finish(a,cfg,ctx){
  const seguroRe=cfg.seguro?/adicionar seguro/:/continuar sem seguro/;
  for(let guard=0;guard<6;guard++){
    const terms=vi('ck-terms-accept');                                  // SO o obrigatorio. Nunca ck-terms-optin / emailOptin.
    if(terms&&!terms.checked){terms.click();if(!terms.checked)(terms.closest('label')||terms).click();ctx.mark('terms')}
    const st=await waitFor(()=>timerRe.test(body())?'paid':(vi('firstName')?'form':(btn(/continuar para o pagamento/)?'topay':(btn(/continuar sem seguro|adicionar seguro/)?'seguro':(/detalhes dos participantes/.test(body())?'meia':null)))),12000,'proximo passo');
    ctx.mark('state:'+st);
    if(st==='paid')break;
    if(st==='meia'){hud('SUA VEZ: escolha o tipo de meia-entrada e clique Salvar (eu retomo)',true);
      await waitFor(()=>!/detalhes dos participantes/.test(body()),180000,'voce escolher a meia');ctx.mark('meia-ok');continue}
    if(st==='form'){await fillAddress(a,ctx);continue}
    if(st==='seguro'){const b=btn(seguroRe);if(!b){hud('SEGURO: botao esperado nao existe - ASSUMA',true);throw new Error('seguro:botao')}b.click();ctx.mark('seguro');continue}
    if(st==='topay'){btn(/continuar para o pagamento/).click();ctx.mark('to-pay');break}}
  await waitFor(()=>timerRe.test(body()),15000,'relogio da reserva');ctx.mark('PAGAMENTO');
  return body().match(/reserva\s*(\d+:\d+)/)[1]}

// ---------- conferencia (o que a pagina mostra, nao o que o plano pretendia) ----------
function readSummary(){return (document.body.innerText||'').split('\n').map(s=>s.trim()).filter(Boolean)
  .filter(l=>/\d{2}\/\d{2}\/\d{4}|cadeira|pista|camarote|arquibancada|inteira|meia|total|r\$/i.test(l)).slice(0,16)}
function verify(opt,date,summary,cfg){const t=low(summary.join(' | '));const prob=[];
  const dates=t.match(/\d{2}\/\d{2}\/\d{4}/g)||[];
  if(date&&dates.length&&!dates.some(x=>x.startsWith(date)))prob.push('data '+date+' ausente; resumo mostra '+[...new Set(dates)].join(','));
  const sectors=['cadeira superior','cadeira inferior','pista premium','pista','arquibancada','camarote'].filter(s=>new RegExp('(^|[^a-z])'+s+'([^a-z]|$)').test(t));
  if(sectors.length&&!sectors.includes(low(opt.sector)))prob.push('setor '+opt.sector+' ausente; resumo mostra '+sectors.join(','));
  const types=['inteira','meia'].filter(x=>t.includes(x));
  for(const it of opt.items){const w=/meia/.test(low(it.t))?'meia':'inteira';if(types.length&&!types.includes(w))prob.push('tipo '+it.t+' ausente; resumo mostra '+types.join(','))}
  const m=summary.map(l=>/total/i.test(l)&&l.match(/r\$\s*([\d.]+,\d{2})/i)).find(Boolean);const total=m?parseFloat(m[1].replace(/\./g,'').replace(',','.')):null;
  if(cfg.maxTotal&&total!=null&&total>cfg.maxTotal)prob.push('total R$'+total+' acima do teto R$'+cfg.maxTotal);
  return{prob,total,verifiable:dates.length>0||sectors.length>0}}

// ---------- entrada ----------
async function run(cfg){
  const ctx={t0:performance.now(),log:[],date:null,mark(s){this.log.push(s+' '+Math.round(performance.now()-this.t0))}};
  if(D.dataset.acBuying&&D.dataset.acBuying!=='free')return{ok:false,reason:'ja em execucao ('+D.dataset.acBuying+')'};
  D.dataset.acBuying='running';const t_start=new Date().toISOString();const tried=[];
  const progress=(extra)=>setStatus(Object.assign({state:'running',t_start,log:ctx.log},extra||{}));progress();
  try{
    hud('COMPRANDO...',false);
    const lay=await waitFor(()=>document.querySelector('button.pk-fest-head')?'lista':(document.querySelector('button.sectorOption')||btn(/ver ingressos|comprar ingressos/)?'mapa':null),15000,'reconhecer layout').catch(()=>null);
    if(!lay){hud('LAYOUT DESCONHECIDO - ASSUMA',true);D.dataset.acBuying='free';const r={ok:false,terminal:false,reason:'layout desconhecido',t_start};setStatus(Object.assign({state:'done'},r));return r}
    ctx.mark('layout:'+lay);
    for(const opt of (cfg.plan||window.__plan)){
      ctx.date=null;progress({trying:opt.label});
      const r=lay==='lista'?await buyList(opt,ctx):await buyMap(opt,ctx);
      if(r.skip){tried.push(opt.label+': '+r.skip+(r.tried?' ['+r.tried.join('; ')+']':''));continue}
      await waitFor(()=>vi('ck-terms-accept')||/detalhes dos participantes/.test(body()),12000,'termos');
      const timer=await finish(cfg.address,{seguro:false},ctx);
      const summary=readSummary();const v=verify(opt,ctx.date,summary,cfg);
      const ok=v.prob.length===0;
      if(!ok)hud('CONFERIR: '+v.prob[0]+' - ASSUMA',true);else hud('PAGAMENTO - reserva '+timer+' - PREENCHA O CARTAO',false);
      D.dataset.acBuying='paid';
      const res={ok,terminal:true,verified:v.verifiable?ok:null,problems:v.prob,planned:{label:opt.label,date:ctx.date,sector:opt.sector},summary,total:v.total,timer,layout:lay,t_start,tried,log:ctx.log,total_ms:Math.round(performance.now()-ctx.t0)};
      setStatus(Object.assign({state:'done'},res));return res}
    hud('NENHUMA OPCAO DISPONIVEL - ASSUMA',true);D.dataset.acBuying='free';
    const r={ok:false,terminal:true,reason:'nenhuma opcao',tried,log:ctx.log,t_start};setStatus(Object.assign({state:'done'},r));return r
  }catch(e){D.dataset.acBuying='free';const r={ok:false,terminal:false,err:String(e),tried,log:ctx.log,t_start,total_ms:Math.round(performance.now()-ctx.t0)};setStatus(Object.assign({state:'done'},r));return r}}

window.__buy=run;
window.__start=cfg=>{run(cfg);return 'started'};
window.__plan=[
 {label:'Superior 2 inteiras',dates:[],sector:'cadeira superior',items:[{t:'inteira',n:2}]},
 {label:'Inferior 2 inteiras',dates:[],sector:'cadeira inferior',items:[{t:'inteira',n:2}]}];
// Exemplo com meia e datas (o usuario decide; meia e declaracao de direito dele):
//  {label:'Superior meia+inteira',dates:['01/01','02/01'],sector:'cadeira superior',items:[{t:'meia-entrada',n:1},{t:'inteira',n:1}]}
})();
