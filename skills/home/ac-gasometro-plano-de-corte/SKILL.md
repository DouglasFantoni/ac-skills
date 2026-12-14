---
name: "ac-gasometro-plano-de-corte"
description: "Monta planos de corte de MDF no site da Gasômetro Madeiras via Claude in Chrome: materiais, fitas, peças, otimização de chapas, comparação de cores e orçamento; também leva peças do Mooble para corte."
metadata:
  category: home
  visibility: private
  version: 0.1.0
---

> **Fonte da verdade:** esta skill vive no repositório `ac-skills` (`skills/home/ac-gasometro-plano-de-corte/`). Nunca edite a cópia instalada no agente: altere no repo, commite e rode `acs update`.

# Plano de corte — Gasômetro Madeiras

Site Django renderizado no servidor (`planodecorte.madeirasgasometro.com.br`), já logado no Chrome do usuário. Quase tudo é **GET com query string** (sem CSRF), então dá para montar o projeto inteiro com `fetch` de dentro da página (mesma origem, cookies de sessão). Só a criação do projeto é POST com CSRF: preencher e enviar o próprio formulário da página.

## Regras

- **Nunca** clicar/chamar "Adicionar ao Carrinho", "Enviar para meu Vendedor", "Enviar para o Whatsapp do meu Vendedor" nem aceitar o aviso "Declaro que conferi as medidas…" sem um "sim" explícito do usuário no chat — são ações com efeito comercial.
- Não alterar nem remover projetos existentes do usuário sem pedir. Testes em um projeto de teste separado; aplicar no projeto final só depois da escolha do usuário.
- Excluir projeto (`/projeto/{id}/remover/`) é permanente: só com confirmação explícita.
- `gm.limparPecas`, `gm.removeMateriais`, `gm.removeFitas` e `gm.removePeca` apagam sem perguntar (algumas em lote): em projeto do usuário, só com confirmação explícita.
- Não digitar senha. Se cair na tela de login, pedir para o usuário entrar.
- Retornar só os campos necessários nas chamadas JS (o filtro do Chrome bloqueia saídas com cookies/tokens). Não extrair o `csrfmiddlewaretoken`.
- Os links de remover/duplicar da UI disparam `confirm()` (trava a extensão): use os GETs via `fetch`.
- Se o Chrome do usuário não aparecer, rode `list_connected_browsers`/`select_browser` (o nome do navegador pode ser o do computador) e chame `tabs_context_mcp` de novo; IDs de aba antigos morrem.
- Não misture clique e navegação para outro site no mesmo `browser_batch` (o modo automático bloqueia): faça cada um em uma chamada separada.

## Fluxo

1. `tabs_context_mcp` → nova aba em `https://planodecorte.madeirasgasometro.com.br/projeto/` (lista de projetos).
2. **Criar projeto**: navegar para `/projeto/criar/`, preencher `input[name=nome]` e `document.forms[0].submit()`. O redirect vai para `/projeto/{pid}/lista-materiais/` — pegar o `pid` de `location.pathname`.
3. Injetar o helper `gm` (seção Biblioteca) e:
   - buscar materiais: `await gm.materiais(tipoId, 'branco 25')` → `[{valor, texto}]` (`valor` = `medida_id`; o texto traz a marca)
   - buscar fitas: `await gm.fitas('Ártico')`
   - adicionar: `gm.addMaterial(pid, tipoId, medidaId)`, `gm.addFita(pid, fitaId)`, `gm.addPeca(pid, {...})`
4. Conferir com `gm.pecas(pid)` (traz id, descrição, qtd, C, L) e abrir `/projeto/{pid}/plano-corte/` (esperar ~10 s, o cálculo roda no cliente) → `gm.resumoPlano()`: quantidade de chapas por material, fitas, serviços e "Valor Total".
   - **Antes de rodar, faça a conta de área** com `gm.area(pid)`: soma das peças ÷ ~5,0 m² úteis por chapa 2750×1850 (≈2730×1830 após refilo) dá o mínimo de chapas. Se a área passa de N chapas, nem tente encaixar em N. Se fica acima de ~92% de N chapas, o otimizador quase nunca encaixa: já planeje N+1 ou proponha reduzir medidas.
   - **Ler as sobras**: o desenho do plano fica num iframe de outra origem (não dá para ler por JS). Use screenshots; as setas ←/→ ao lado do seletor de material trocam de chapa (posição aproximada (281,181)/(300,181) na janela padrão). A chapa aparece com 2750 na horizontal e 1850 na vertical; as áreas hachuradas são sobra. Estime as medidas dos retalhos pela proporção dos pixels.
   - **Sempre reportar a sobra**: % = 1 − área das peças ÷ (chapas × 5,09 m²), e os principais retalhos aproveitáveis (ex.: "<L>×<C> cm na chapa <n>"). Quando sobra muito, sugira peças extras que caibam nos retalhos.
   - **Testes "cabe mais X?"**: adicione a peça com a descrição começando por `TESTE`, rode o plano, leia as chapas e remova com `gm.removeTeste(pid)`. Teste também a variação com metade da quantidade: muitas vezes 1 peça cabe e 2 não.
5. **Otimizar** (ver abaixo) e repetir 4 até ficar bom. `location.reload()` apaga os helpers injetados: reinjetar.
6. Reportar: peças, material, nº de chapas, valor total, screenshot da chapa (`save_to_disk` + SendUserFile) e link do projeto. Parar aí; envio/carrinho só se o usuário pedir.

## Endpoints

| Ação | Requisição |
|---|---|
| Buscar material | `GET /material/medida/?tipo_id={t}&busca={texto}` → `{lista:[{valor,texto,imagem}]}` |
| Buscar fita | `GET /fita/medida/?busca={texto}` → idem |
| Adicionar material | `GET /projeto/{pid}/adicionar-material/?tipo_id={t}&medida_id={m}&medida=x` |
| Remover material | link `a[href*="remover-material"]` da tabela em `lista-materiais/` (GET via fetch) |
| Concluir materiais | `GET /projeto/{pid}/avancar-material/` |
| Adicionar fita | `GET /projeto/{pid}/adicionar-fita/?medida_id={f}&medida=x` |
| Remover fita | link `a[href*="remover-fita"]` da tabela em `lista-fitas/` |
| Concluir fitas | `GET /projeto/{pid}/avancar-fita/` |
| Adicionar peça | `GET /projeto/{pid}/adicionar-peca/?peca_id=&descricao&modulo&material_medida_id&quantidade&comprimento&largura[&ignorar_veio=ok]&fita_c1..fita_l2={fitaId}&fita_c1_check=ok…` |
| Remover peça | `GET /projeto/{pid}/remover-peca/?peca_id={id}` |
| Concluir peças | `GET /projeto/{pid}/avancar-peca/` |
| Telas | `/projeto/{pid}/` (resumo), `lista-materiais/`, `lista-fitas/`, `lista-pecas/`, `lista-acessorios/`, `plano-corte/`, `alterar/` (nome) |

Sucesso/erro vem no `.alert` do HTML de resposta ("Peça adicionada com sucesso.").

**Tipos (`tipo_id`)**: 4 Compensados · 5 MDF · 9 MDF Canaletado e Perfurado · 6 MDP · 8 OSB · 11 Painel Decorativo · 7 Valchromat/Forescolor.

**IDs já vistos** (conferir com a busca; preços são só ordem de grandeza e podem estar desatualizados): MDF 25 mm — Branco Ártico Trama Duratex 120 (R$ 491) · Branco Texturizado Duratex 33 / Berneck 2587 / Guararapes 1008 (R$ 620) · Branco Liso Duratex 1699 (R$ 650) · RUC Hidro Branco Tx Guararapes 1724 (R$ 736) · Beige Matt Arauco 2597 (R$ 874) · Areia Matt Guararapes 1078 (R$ 894) · Freijó Puro Essencial Wood 1309 (R$ 968). Freijó 15/18 = 1307/1308; Hidro Freijó 15/18 = 2250/2251; Branco Diamante Trama 18 = 9. Fitas 35 mm: Trama Branco Ártico 766 · Matt Beige 865 · Freijó Puro 15 (22 mm = 14, 64 mm = 16).

**Editar peça**: passar `peca_id` em `adicionar-peca` **não edita, duplica**. Para editar: adicionar a versão nova e remover a antiga (`remover-peca`).

## Peças: convenções

- `comprimento` (C) e `largura` (L) em mm. Sem `ignorar_veio`, C fica ao longo dos 2750 mm da chapa (sentido do veio).
- Bordas: **C1/C2** = as duas bordas do comprimento (C1 = frente no desenho), **L1/L2** = as do lado da largura. Prateleira encostada em 3 lados: fita só na frente. Peça solta/visível: C1 C2 L1 L2.
- Fita compatível com a espessura: 15–18 mm → fita **22 mm**; 25 mm → **35 mm**; mais grosso → 64 mm. Mesmo padrão/marca do MDF.
- Cores lisas vêm com "ignorar veio" marcado automaticamente na UI; madeirados não.
- Materiais e fitas precisam estar no projeto antes de usar nas peças.
- Prateleira de 1,40 m ou mais com carga (panelas): usar 25 mm; 18 mm empena.

## Otimização (sempre conferir)

O plano é calculado por material: cada material/espessura é uma chapa separada. Depois de montar, ler o nº de chapas por material. Se uma chapa extra serve para pouca coisa:
1. `ignorar_veio=ok` nas peças onde o veio não importa permite girar e costuma economizar uma chapa. Avisar que o veio daquelas peças fica atravessado.
2. **Forçar a orientação** quando o otimizador não acha o encaixe (ele tende a pôr tudo em colunas). Para uma peça ficar "em pé", cadastre invertida (`c` = largura real, `l` = comprimento real, sem `ignorar_veio`) e passe a fita da frente para `l1`. Caso real: com as peças longas deitadas numa faixa e as demais em pé na outra, tudo coube em 1 chapa 2750×1850. A margem é apertada: refilo + serra consomem ~30 mm por direção, então 10 mm a mais em uma medida já pode impedir o encaixe. Com 96% de aproveitamento de área não cabe.
3. Ajustar medidas por poucos mm (ex.: 20 mm na profundidade) só com aprovação.
4. Unificar espessura/material.
5. **Comparar cores**: adicionar vários materiais ao projeto de teste mostra o preço unitário de cada um no `plano-corte` (qtd 0). Preços variam muito na mesma espessura (brancos 25 mm de R$ 491 a R$ 920). Cores lisas eliminam o problema do veio. Fotos: a imagem do site é miniatura; usar busca de imagens pelo nome + marca.
6. **Peça longa sozinha na faixa**: se a última chapa leva só uma ou duas peças pequenas, procure uma peça comprida que esteja deitada ocupando uma faixa de ponta a ponta numa chapa cheia e cadastre-a em pé (truque do item 2). Caso real: uma única peça com pouco mais de meio comprimento de chapa, passada de deitada para em pé, reduziu de 3 para 2 chapas.
Sempre mostrar o antes/depois em chapas e R$.

## Integração com o Mooble

No editor do Mooble (skill `ac-mooble-planner`), `mb.list({ includeCeiling: true })` dá as peças (sem a opção, o que está a 2 m de altura ou mais fica de fora): para prateleiras "Prateleira Editável", C = `w`, L = `d`, espessura = `h`. Agrupar por medidas iguais para a quantidade, nomear `modulo` pelo ambiente.

- **O Mooble é a fonte da verdade**: antes de montar ou responder sobre quantidades, liste TODAS as peças do projeto, em todas as paredes e pais, não só `wallA`. Inclua "Prateleira Editável", "Tampo Linear" e outros tampos e laterais. Ignore os decorativos (Detergente, Balde, Vassoura, Toalha, Cesto…). Nomes vêm de `GetSpec/{specificationId}`. Erros reais: contar menos prateleiras do que havia (mais de uma por nível para cobrir a parede inteira) e esquecer peças que estavam em outra parede.
- Ao reduzir medidas para caber em menos chapas (ex.: reduzir a profundidade), registre no reporte a medida original do Mooble e a usada, para o usuário poder voltar atrás.
- Medidas tiradas do Mooble são de desenho: peça para conferir com trena (nichos, vãos de equipamentos, profundidade de tampos) antes do corte.
- Saída do JS no Mooble: o filtro do Chrome trunca e bloqueia saídas longas. Devolva uma linha por peça (`nome|pai|x,y,z|w×d×h`) e pagine com `slice`.

## Depois do corte: suportes (estimativas, conferir com o usuário)

Referências de um projeto real, para dimensionar mão-francesa e cantoneira ao mesmo tempo que as peças:
- MDF 25 mm (E ≈ 3 GPa). Prateleira de ~3 m (2 tábuas) com 4 mãos-francesas (uma perto de cada ponta e duas perto do meio) aguenta ~39 kg úteis; com 3 suportes ~21 kg; 4 suportes com espaçamento uniforme rendem menos (~31 kg). Tábua de ~1,4 m com 2 suportes ~20 kg.
- Use ~50% da capacidade nominal do suporte (anúncio de 30 kg → conte 15 kg por suporte).
- Apoio em 3 lados: cantoneira de alumínio contínua 25×25×1,1 mm (a de 0,7 mm foi rejeitada). Com barras de 2 m, a sobra de um corte longo muitas vezes só serve para um lado curto, e dividir o total por 2 m subestima a quantidade: faça o plano de corte das barras antes de fechar e some parafusos/buchas para escolher o kit.
- Base de impressora 3D: considere o peso e a profundidade total com a mesa móvel no curso máximo, mais base e filamentos, e use 5–6 suportes. O suporte deve cobrir ~85% ou mais da profundidade da bancada (um tamanho abaixo não basta). Conferir sempre a profundidade da prateleira contra o comprimento do suporte.
- Anúncios de suporte: confira estoque no carrinho antes de fechar (kits esgotam) e o tamanho real (altura × profundidade).

## Biblioteca

```js
window.gm = (() => {
  const page = async (path, q = {}) => {
    const u = new URL(path, location.origin);
    Object.entries(q).forEach(([k, v]) => u.searchParams.set(k, v));
    const html = await (await fetch(u, { credentials: 'include' })).text();
    return new DOMParser().parseFromString(html, 'text/html');
  };
  const alert = (d) => ((d.querySelector('.alert') || {}).textContent || '').replace(/[×\s]+/g, ' ').trim();
  const json = async (path, q) => { const u = new URL(path, location.origin); Object.entries(q).forEach(([k, v]) => u.searchParams.set(k, v)); return (await (await fetch(u, { credentials: 'include' })).json()).lista.map(x => ({ valor: x.valor, texto: x.texto.replace(/\s+/g, ' ') })); };
  const links = async (path, sel) => [...(await page(path)).querySelectorAll(sel)].map(a => ({ href: a.getAttribute('href'), linha: a.closest('tr').innerText.replace(/\s+/g, ' ').trim().slice(0, 160) }));
  return {
    materiais: (tipoId, busca) => json('/material/medida/', { tipo_id: tipoId, busca }),
    fitas: (busca) => json('/fita/medida/', { busca }),
    addMaterial: async (pid, tipoId, medidaId) => alert(await page(`/projeto/${pid}/adicionar-material/`, { tipo_id: tipoId, medida_id: medidaId, medida: 'x' })),
    addFita: async (pid, fitaId) => alert(await page(`/projeto/${pid}/adicionar-fita/`, { medida_id: fitaId, medida: 'x' })),
    // p: {descricao, modulo, material, qtd, c, l, fita, bordas:['c1','c2','l1','l2'], ignorarVeio}
    addPeca: async (pid, p) => {
      const q = { peca_id: '', fita_c1: '', fita_c2: '', fita_l1: '', fita_l2: '', descricao: p.descricao, modulo: p.modulo || '',
        material_medida_id: p.material, quantidade: p.qtd, comprimento: p.c, largura: p.l };
      for (const e of (p.bordas || [])) { q['fita_' + e] = p.fita; q['fita_' + e + '_check'] = 'ok'; }
      if (p.ignorarVeio) q.ignorar_veio = 'ok';
      return alert(await page(`/projeto/${pid}/adicionar-peca/`, q));
    },
    removePeca: async (pid, pecaId) => alert(await page(`/projeto/${pid}/remover-peca/`, { peca_id: pecaId })),
    // [{id, desc, qtd, c, l}] — a linha da tabela tem "Descrição ... Módulo" e as células numéricas qtd/C/L
    pecas: async (pid) => [...(await page(`/projeto/${pid}/lista-pecas/`)).querySelectorAll('a[href*="remover-peca"]')].map(a => {
      const tr = a.closest('tr');
      const nums = [...tr.querySelectorAll(':scope > td')].map(t => t.textContent.replace(/\s+/g, ' ').trim()).filter(t => /^\d+$/.test(t)).map(Number);
      return { id: new URL(a.getAttribute('href'), location.origin).searchParams.get('peca_id'), desc: ((tr.textContent.match(/Descrição\s+(.*?)\s+Módulo/s) || [])[1] || '').trim(), qtd: nums[0], c: nums[1], l: nums[2] };
    }),
    // área total das peças (m²) e mínimo teórico de chapas 2750×1850
    area: async (pid) => { const a = (await gm.pecas(pid)).reduce((s, p) => s + p.qtd * p.c * p.l / 1e6, 0); return { m2: +a.toFixed(3), chapasMin: Math.ceil(a / 5.0) }; },
    removeTeste: async (pid) => { const r = []; for (const p of (await gm.pecas(pid)).filter(p => /^TESTE/.test(p.desc))) r.push(await gm.removePeca(pid, p.id)); return r; },
    limparPecas: async (pid) => { for (const p of await gm.pecas(pid)) await gm.removePeca(pid, p.id); },
    // remove materiais/fitas cuja linha casa com o regex (ex.: /Freij/)
    removeMateriais: async (pid, re) => { const r = []; for (const x of (await links(`/projeto/${pid}/lista-materiais/`, 'a[href*="remover-material"]')).filter(x => re.test(x.linha))) r.push(alert(await page(x.href))); return r; },
    removeFitas: async (pid, re) => { const r = []; for (const x of (await links(`/projeto/${pid}/lista-fitas/`, 'a[href*="remover-fita"]')).filter(x => re.test(x.linha))) r.push(alert(await page(x.href))); return r; },
    // na aba do plano-corte (após ~8 s): linhas com quantidade > 0 + total
    resumoPlano: () => [...document.querySelectorAll('tr')].map(t => t.innerText.replace(/\s+/g, ' ')).filter(t => / [1-9]\d* R\$ [\d.,]+ R\$ [1-9]/.test(t)).join(' || ') + ' || ' + (document.body.innerText.match(/Valor dos Serviços\s*R\$ [\d.,]+|Valor Total\s*R\$ [\d.,]+/g) || []).join(' '),
  };
})();
```
