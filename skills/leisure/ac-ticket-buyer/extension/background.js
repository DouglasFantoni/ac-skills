// Service worker: notificacoes (com dedupe e foco na aba) e claim atomico da compra.
// Mensagens: {type:'notify',id,title,message} | {type:'claim'} -> {ok,plan,address,slug} | {type:'done',terminal}
let chain=Promise.resolve();
const tabOf={};
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
  if(!m)return;
  if(m.type==='notify'){
    const id=m.id||('n'+Date.now());if(sender.tab)tabOf[id]={tab:sender.tab.id,win:sender.tab.windowId};
    chrome.notifications.create(id,{type:'basic',iconUrl:'icon.png',title:m.title||'AC Ticket Buyer',message:m.message||'',requireInteraction:true,priority:2});
    if(m.focus&&sender.tab){try{chrome.tabs.update(sender.tab.id,{active:true});chrome.windows.update(sender.tab.windowId,{focused:true})}catch(e){}}
    return;}
  if(m.type==='claim'){   // serializado: so uma aba recebe a armada
    chain=chain.then(async()=>{
      const s=await chrome.storage.local.get(['armed','slug','expiresAt','plan','claimedBy']);
      const sess=await chrome.storage.session.get('address');   // endereco so em memoria (nunca em disco)
      if(s.expiresAt&&Date.now()>s.expiresAt)await chrome.storage.session.remove('address');
      const slug=m.slug||'';
      if(!s.armed||(s.expiresAt&&Date.now()>s.expiresAt)||(s.slug&&slug!==s.slug)||s.claimedBy)return{ok:false,why:!s.armed?'desarmado':(s.claimedBy?'ja reivindicado':(s.expiresAt&&Date.now()>s.expiresAt?'expirou':'evento diferente'))};
      await chrome.storage.local.set({claimedBy:sender.tab?sender.tab.id:-1});
      if(sender.tab){try{chrome.tabs.update(sender.tab.id,{active:true});chrome.windows.update(sender.tab.windowId,{focused:true})}catch(e){}}
      return{ok:true,plan:s.plan,address:sess.address};
    }).then(reply,()=>reply({ok:false,why:'erro'}));
    return true;}
  if(m.type==='done'){    // terminal: desarma e apaga o endereco; nao-terminal: libera para nova tentativa
    chain=chain.then(async()=>{
      if(m.terminal){await chrome.storage.local.set({armed:false,claimedBy:null});await chrome.storage.session.remove('address')}
      else await chrome.storage.local.set({claimedBy:null});
    }).then(()=>reply({ok:true}),()=>reply({ok:false}));
    return true;}
});
chrome.notifications.onClicked.addListener(id=>{const t=tabOf[id];if(t){try{chrome.tabs.update(t.tab,{active:true});chrome.windows.update(t.win,{focused:true})}catch(e){}}chrome.notifications.clear(id)});
