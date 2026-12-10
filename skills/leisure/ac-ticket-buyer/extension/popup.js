const $=id=>document.getElementById(id);
const okPlan=p=>p===null||(Array.isArray(p)&&p.length&&p.every(o=>o&&typeof o.sector==='string'&&Array.isArray(o.items)&&o.items.length&&o.items.every(i=>i&&typeof i.t==='string'&&Number.isInteger(i.n)&&i.n>0)));
async function load(){const s=await chrome.storage.local.get(['armed','slug','expiresAt','plan','lastRun','claimedBy']);
 await chrome.storage.local.remove('address');   // legado: endereco nao fica mais em disco
 s.address=(await chrome.storage.session.get('address')).address;
 const live=s.armed&&(!s.expiresAt||Date.now()<s.expiresAt);
 $('st').textContent=live?('ARMADO ate '+new Date(s.expiresAt).toLocaleTimeString()+(s.claimedBy?' (em execucao)':'')):'desarmado';$('st').style.color=live?'#0a7a2f':'#888';
 $('slug').value=s.slug||'';$('plan').value=s.plan?JSON.stringify(s.plan,null,1):'';$('addr').value=s.address?JSON.stringify(s.address,null,1):'';
 $('last').textContent=s.lastRun?'Ultima execucao:\n'+JSON.stringify(s.lastRun,null,1):''}
async function save(){let plan=null,address=null;try{plan=$('plan').value.trim()?JSON.parse($('plan').value):null;address=$('addr').value.trim()?JSON.parse($('addr').value):null}catch(e){$('last').textContent='JSON invalido';return false}
 if(!okPlan(plan)){$('last').textContent='Plano invalido: cada opcao precisa de sector (texto) e items [{t,n}]';return false}
 await chrome.storage.local.set({plan,slug:$('slug').value.trim()});if(address)await chrome.storage.session.set({address});else await chrome.storage.session.remove('address');return true}
$('save').onclick=async()=>{await save();load()};
$('arm').onclick=async()=>{if(!(await save()))return;if(!$('slug').value.trim()){$('last').textContent='Informe o slug do evento';return}
 await chrome.storage.local.set({armed:true,claimedBy:null,expiresAt:Date.now()+Math.max(1,+$('ttl').value||120)*60000});load()};
$('dis').onclick=async()=>{await chrome.storage.local.set({armed:false,claimedBy:null});await chrome.storage.session.remove('address');load()};
load();
