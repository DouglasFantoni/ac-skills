// Trechos prontos para o `javascript_tool` (Claude in Chrome) no Facebook Marketplace.
// O tool avalia como REPL: cole UM bloco por chamada; o valor da última expressão é retornado.
// Os blocos que declaram variáveis vêm entre { }, para poder repetir na mesma aba sem "already been declared".
// Não navegue por JS (use `navigate`) nem use JS para clicar o menuitem de "Renovar".
// Clique via JS que dispara navegação ("Atualizar") pode devolver "Inspected target navigated": conferir na lista.

// 1) DESCRIÇÃO no formulário de criação (React ignora .value direto: usar o setter nativo + eventos)
//    Troque o conteúdo de TEXTO (sem crase nem ${ dentro dele). Depois confira o retorno (tamanho) e o screenshot.
{
  const TEXTO = `...`;
  const ta = document.querySelector('textarea');
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, TEXTO);
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  ta.dispatchEvent(new Event('change', { bubbles: true }));
  ta.value.length;
}

// 2) CONFERIR o formulário antes de avançar (comboboxes, checkboxes e campos de texto)
//    Em "textos", conferir se a Localização é o bairro e a cidade definidos no SKILL.md.
({
  combos: [...document.querySelectorAll('[role=combobox]')].map(e => e.innerText.replace(/\n/g, ' | ').slice(0, 60)),
  checks: [...document.querySelectorAll('input[type=checkbox]')].map(c => [c.getAttribute('aria-label'), c.checked]),
  textos: [...document.querySelectorAll('input[type=text], input:not([type])')].map(i => i.value).filter(Boolean),
});

// 3) LISTA DE ANÚNCIOS (marketplace/you/selling): rolar para carregar tudo, depois ler
for (let i = 0; i < 8; i++) { window.scrollTo(0, document.body.scrollHeight); await new Promise(r => setTimeout(r, 1200)); }
window.scrollTo(0, 0);
// em seguida: get_page_text (status, preço, "N cliques no classificado") e:
// (há dois botões "Mais opções" por anúncio: o total abaixo conta os dois)
{
  const t = document.body.innerText;
  [t.includes('Dica'), t.includes('Renovar'), document.querySelectorAll('[aria-label*="Mais opções para"]').length];
}

// 4) MENU "..." de um anúncio: abrir com CLIQUE REAL (computer left_click no ref do botão
//    `Mais opções para <título>`, achado com `find`) e então listar os itens:
await new Promise(r => setTimeout(r, 1200)); // sem espera a leitura volta vazia/undefined
[...document.querySelectorAll('[role=menuitem]')].map(e => e.innerText.trim());
// "Renovar (N dias)" = ainda não liberado; "Renovar classificado" = pode renovar (clique REAL no menuitem).
// Fechar com a tecla Escape.

// 5) CONFIRMAR PUBLICAÇÃO (após "Postar", a URL vira marketplace/you/selling)
//    Troque o título (entre crases, para aceitar aspas e apóstrofos).
await new Promise(r => setTimeout(r, 3000));
{
  const tx = document.body.innerText;
  const k = tx.indexOf(`TITULO DO ANUNCIO`);
  k >= 0 ? tx.slice(k, k + 260) : 'NAO ENCONTRADO';
}

// 6) EDITAR PREÇO/DESCRIÇÃO (tudo via JS): ver a seção "Editar preço/descrição" do SKILL.md.
//    Preço: input cujo valor começa com "R$": setter de HTMLInputElement.prototype + eventos input/change.

// UPLOAD DE FOTOS: NÃO é JS. Usar a ferramenta file_upload (origin https://www.facebook.com,
// ref do `button type=file`, paths em ordem, sozinha). Ver "Upload de fotos" no SKILL.md.
