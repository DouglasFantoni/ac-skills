/*
 * ac-website-scrapper: helper injetável na página via javascript_tool (Claude in Chrome).
 * Cole o arquivo inteiro como `text`. Em navegação de página inteira o contexto morre: injete de novo.
 * Tudo vive em window.__acs. Nada sai da página por conta própria: o HTML vai para Downloads (blob).
 * Valores de campos NUNCA são devolvidos (só tamanho); textos passam por máscara de CPF/CNPJ/e-mail/JWT.
 * O HTML salvo sai com value de input hidden longo, meta csrf/token e nonce redigidos e CPF/CNPJ/e-mail/JWT mascarados.
 * Para capturar sem redigir, passe {raw:true} em save/saveWhenReady/sweep (só em teste, sem dado real).
 * Página pequena de verdade? Passe {minBytes: 0} em ready/saveWhenReady.
 */
(() => {
  if (window.__acs && window.__acs.v === 1) return 'acs já carregado';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Ações que efetivam algo: o helper se recusa a clicar (allowRisky exige decisão explícita do usuário).
  // Inclui salvar/cancelar/gravar (mudam o estado do fluxo) e os equivalentes em inglês.
  const DENY = /(conclu|finaliz|enviar|envio|submit|pagar|pagamento|confirmar|excluir|apagar|deletar|remover|emitir|assinar|transmitir|comprar|checkout|retificar|salvar|gravar|cancelar|aprovar|autorizar|protocolar|registrar|cadastrar|solicitar|contratar|aceitar)|\b(send|delete|remove|pay|purchase|buy|confirm|sign|cancel|save|finish|accept|place order)\b/i;
  const maskPii = (s) =>
    String(s == null ? '' : s)
      .replace(/(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/g, '<CPF>')
      .replace(/(?<!\d)\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}(?!\d)/g, '<CNPJ>')
      .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<EMAIL>')
      .replace(/eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{10,}/g, '<JWT>');
  const mask = (s) => maskPii(s).replace(/\s+/g, ' ').trim();
  const vis = (e) => !!(e && (e.offsetParent || (e.getClientRects && e.getClientRects().length)));
  const slug = (s) =>
    mask(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 50) || 'x';
  const labelOf = (e) => {
    let t = '';
    if (e.id) { const l = document.querySelector('label[for="' + CSS.escape(e.id) + '"]'); if (l) t = l.innerText; }
    if (!t) {
      const l = e.closest('label');
      if (l) { const c = l.cloneNode(true); c.querySelectorAll('select,option,input,textarea').forEach((x) => x.remove()); t = c.textContent; }
    }
    if (!t) t = e.getAttribute('aria-label') || e.placeholder || e.title || '';
    if (!t && e.parentElement) t = e.parentElement.innerText || '';
    return mask(t).slice(0, 140);
  };
  // Só uma linha curta que seja o aviso ("Carregando...", "Aguarde um momento") conta; "aguarde 5 dias" no texto da página não.
  const LOADING_LINE = /^\W*(carregando|loading|aguarde|processando)(\s+\S+){0,2}[\s.…]*$/i;
  const isLoadingText = (txt) => String(txt || '').split('\n').some((l) => LOADING_LINE.test(l.trim()));
  const loading = () =>
    isLoadingText(document.body.innerText) ||
    [...document.querySelectorAll('.spinner,.loading,.loader,[aria-busy="true"],[role=progressbar]')].some(vis);
  const html = () => document.documentElement.outerHTML;

  // HTML para salvar: cópia do DOM com tokens redigidos e dados pessoais mascarados (a menos que {raw:true}).
  function serialize(opts) {
    const o = Object.assign({ raw: false }, opts);
    if (o.raw) return html();
    const root = document.documentElement.cloneNode(true);
    root.querySelectorAll('input[type=hidden]').forEach((e) => { if ((e.getAttribute('value') || '').length >= 16) e.setAttribute('value', '[REDACTED]'); });
    root.querySelectorAll('meta[name*="csrf" i],meta[name*="token" i],meta[name*="nonce" i]').forEach((e) => e.setAttribute('content', '[REDACTED]'));
    root.querySelectorAll('[nonce]').forEach((e) => e.setAttribute('nonce', '[REDACTED]'));
    return maskPii(root.outerHTML);
  }

  // Espera sumir "Carregando" e o tamanho do HTML estabilizar. Página vazia (poucos KB) = capturou cedo demais.
  async function ready(opts) {
    const o = Object.assign({ max: 25000, stableMs: 1500, minBytes: 5000 }, opts);
    const t0 = Date.now();
    let last = -1, since = Date.now();
    while (Date.now() - t0 < o.max) {
      const n = html().length;
      if (n !== last) { last = n; since = Date.now(); }
      if (!loading() && n >= o.minBytes && Date.now() - since >= o.stableMs) return { ok: true, bytes: n };
      await sleep(400);
    }
    return { ok: false, bytes: html().length, aviso: 'timeout: página pode estar incompleta' };
  }

  function save(name, opts) {
    const o = Object.assign({ raw: false }, opts);
    const body = '<!DOCTYPE html>\n<!-- captured ' + location.origin + location.pathname + ' ' + new Date().toISOString() + ' -->\n' + serialize(o);
    const a = document.createElement('a');
    const url = URL.createObjectURL(new Blob([body], { type: 'text/html' }));
    a.href = url;
    a.download = name.endsWith('.html') ? name : name + '.html';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return { name: a.download, bytes: body.length, redacted: !o.raw };
  }
  async function saveWhenReady(name, opts) {
    const r = await ready(opts);
    return Object.assign(save(name, opts), { ready: r.ok });
  }

  function inventory() {
    const fields = [...document.querySelectorAll('input,select,textarea')]
      .filter((e) => e.type !== 'hidden')
      .map((e) => {
        const f = { tag: e.tagName.toLowerCase(), type: e.type, visible: vis(e), label: labelOf(e) };
        if (e.id && e.id.length < 70 && !/^[A-Za-z0-9+/=_-]{40,}$/.test(e.id)) f.id = mask(e.id); // ids ofuscados não ajudam
        if (e.required || e.getAttribute('aria-required') === 'true' || /\*\s*$/.test(f.label)) f.required = true;
        if (e.type === 'radio' || e.type === 'checkbox') f.checked = e.checked;
        else if (e.tagName === 'SELECT') f.options = [...e.options].slice(0, 80).map((o) => mask(o.value + '|' + o.text));
        else f.valueLen = (e.value || '').length;
        return f;
      });
    const btn = [...document.querySelectorAll('a,button,input[type=button],input[type=submit],[role=button],[role=tab]')]
      .filter(vis)
      .map((e) => mask(e.innerText || e.value || e.getAttribute('aria-label') || '').slice(0, 60))
      .filter(Boolean);
    const dialogs = [...document.querySelectorAll('[role=dialog],.modal,.ui-dialog')].filter(vis).map((d) => ({
      text: mask(d.innerText).slice(0, 500),
      buttons: [...d.querySelectorAll('button,a,input[type=button]')].filter(vis).map((b) => mask(b.innerText || b.value).slice(0, 80)).filter(Boolean),
    }));
    return {
      url: location.origin + location.pathname, // sem query string (pode ter token)
      title: mask(document.title),
      htmlBytes: html().length,
      loading: loading(),
      headings: [...document.querySelectorAll('h1,h2,h3,legend')].filter(vis).map((h) => mask(h.innerText).slice(0, 100)),
      fields,
      hiddenInputs: document.querySelectorAll('input[type=hidden]').length,
      buttons: btn.map((t) => ({ t, risky: DENY.test(t) })),
      dialogs,
    };
  }

  // Seta valor como o usuário faria (eventos input/change/blur): necessário em frameworks e datepickers.
  function set(el, value) {
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    el.focus();
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.blur();
  }

  // Clica em link/botão pelo texto. Recusa ações que efetivam algo, salvo allowRisky (só com ordem do usuário).
  function click(text, opts) {
    const o = Object.assign({ allowRisky: false }, opts);
    const re = text instanceof RegExp ? text : new RegExp('^\\s*' + String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const el = [...document.querySelectorAll('a,button,input[type=button],input[type=submit],[role=button],[role=tab]')].filter(vis).find((e) => re.test(e.innerText || e.value || ''));
    if (!el) return { clicked: false, motivo: 'não achou' };
    const t = mask(el.innerText || el.value);
    if (DENY.test(t) && !o.allowRisky) return { clicked: false, motivo: 'ação que efetiva algo, recusada: ' + t };
    el.click();
    return { clicked: true, text: t };
  }

  // Varre as variações de um grupo: cada radio/opção de select/checkbox -> salva HTML + diff de campos visíveis. Restaura o estado.
  async function sweep(kind, opts) {
    const o = Object.assign({ prefix: 'var', settle: 2500, scope: document, only: null }, opts);
    const visibleLabels = () => new Set([...document.querySelectorAll('input,select,textarea')].filter((e) => e.type !== 'hidden' && vis(e)).map(labelOf));
    const items = [];
    if (kind === 'select') {
      const s = o.select, initial = s.value;
      [...s.options].forEach((op, i) => { if (op.value !== '') items.push({ i, label: op.text, apply: () => set(s, op.value), restore: () => set(s, initial) }); });
    } else {
      const els = [...o.scope.querySelectorAll('input[type=' + kind + ']')].filter(vis);
      const initial = els.find((e) => e.checked);
      els.forEach((e, i) => {
        const was = e.checked;
        items.push({
          i, label: labelOf(e), wasChecked: was,
          apply: () => { if (kind !== 'checkbox' || !e.checked) e.click(); },
          restore: () => { if (kind === 'checkbox') { if (e.checked !== was) e.click(); } else if (initial && !initial.checked) initial.click(); },
        });
      });
    }
    const out = [];
    // Mudar opção pode disparar envio/navegação em portais antigos: se a URL mudar, interrompe e avisa.
    const startUrl = location.href;
    const moved = () => location.href !== startUrl;
    for (const it of items) {
      if (moved()) { out.push({ aviso: 'URL mudou durante a varredura (' + mask(location.origin + location.pathname) + '); interrompi sem restaurar. Confira o estado do fluxo.' }); break; }
      const before = visibleLabels();
      it.apply();
      await sleep(o.settle);
      const r = await ready({ max: 15000 });
      const after = visibleLabels();
      const name = o.prefix + '_' + String(it.i).padStart(2, '0') + '_' + slug(it.label);
      const saved = save(name, o);
      out.push({ i: it.i, opcao: it.label, arquivo: saved.name, bytes: saved.bytes, ready: r.ok, novosCampos: [...after].filter((x) => !before.has(x)), sumiram: [...before].filter((x) => !after.has(x)) });
      await sleep(900); // evita bloqueio de downloads múltiplos
      if (moved()) { out.push({ aviso: 'URL mudou ao aplicar "' + it.label + '" (' + mask(location.origin + location.pathname) + '); interrompi sem restaurar. Confira o estado do fluxo.' }); break; }
      it.restore();
      await sleep(600);
    }
    if (kind === 'radio' && !items.some((x) => x.wasChecked)) out.push({ aviso: 'nenhum radio vinha marcado: o último testado continua marcado (radio não desmarca).' });
    return out;
  }

  window.__acs = { v: 1, sleep, mask, maskPii, vis, ready, serialize, save, saveWhenReady, inventory, set, click, sweep, isLoadingText, DENY };
  return 'acs carregado';
})();
