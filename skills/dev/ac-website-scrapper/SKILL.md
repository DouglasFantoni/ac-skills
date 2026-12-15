---
name: ac-website-scrapper
description: Mapeia o fluxo de qualquer site (wizard, formulário em etapas, portal logado) navegando com a extensão Claude in Chrome. Salva o HTML de cada tela e de cada variação (opções, modais, campos condicionais), descobre as regras e a lógica do fluxo e entrega um índice do fluxo mais um documento de regras. Use para analisar, mapear, documentar ou fazer engenharia reversa de um site, antes de automatizar ou integrar. Nunca finaliza a ação (concluir, enviar, pagar, excluir).
metadata:
  category: dev
  version: 0.1.0
---

> **Fonte da verdade:** esta skill vive no repositório `ac-skills` (`skills/dev/ac-website-scrapper/`). Nunca edite a cópia instalada no agente: altere no repo, commite e rode `acs update`.

# ac-website-scrapper

PT-BR, direto. Funciona para **qualquer site**. Você navega pelo Chrome do usuário (extensão Claude in Chrome), **salva o HTML de cada tela e de cada variação** e vai **anotando as regras** que descobre. A saída é uma pasta com os HTMLs, um `INDEX.md` (mapa do fluxo) e um `REGRAS_E_DESCOBERTAS.md` (lógica, regras, armadilhas). Toda informação é importante: na dúvida, capture.

Arquivos desta skill: `scripts/capture-helper.js` (helper injetável na página) e `references/modelos.md` (modelos dos dois documentos e checklist de descoberta).

## Limites fixos (não negociáveis)
- **Nunca** clicar no que efetiva algo: concluir, finalizar, enviar, transmitir, pagar, comprar, confirmar, assinar, emitir, excluir, retificar. O helper recusa esses textos. Só libere (`allowRisky`) com ordem explícita do usuário para aquela ação.
- Em dúvida se um botão é só navegação ou grava algo, **não clique** e pergunte.
- Nunca digitar senha, código, cartão, documento do usuário. Login é do usuário (peça para ele entrar, ou use o fluxo de credenciais da sessão). Sem contornar CAPTCHA, antibot ou limite de acesso.
- Só mapeie conta, perfil e registros que o usuário **autorizou**. Se o site mostrar outra entidade/perfil do que o esperado, **pare e confirme** antes de capturar.
- Preencher campos de teste é permitido para destravar as telas, mas não salve rascunho nem cancele sem decidir antes: em muitos sites o estado do fluxo fica na sessão do servidor.
- Prefira registros de teste. Se só existirem dados reais, avise que os HTMLs terão dados pessoais.

## Pré-voo
1. Carregue as ferramentas do Chrome em **uma** chamada de ToolSearch (`tabs_context_mcp`, `navigate`, `computer`, `read_page`, `find`, `javascript_tool`, `get_page_text`, `read_network_requests`, `tabs_create_mcp`, `tabs_close_mcp`).
2. `tabs_context_mcp` primeiro; abra aba nova (só reuse a do usuário se ele pedir). Se o site pedir permissão ou login, avise e espere.
3. Confirme **onde** você está (conta/perfil/módulo) lendo o cabeçalho da página, antes da primeira captura.
4. Defina com o usuário (ou assuma e diga) o **objetivo** (qual fluxo), o **ponto de parada** (a ação final que não será clicada) e os **registros de teste**.
5. Para tirar os HTMLs da página sem passar pelo contexto, o helper baixa os arquivos em Downloads. Peça acesso **somente leitura** à pasta Downloads (`device_request_folder_access`, `read_only: true`) e depois use `device_stage_files`. Sem o dispositivo: devolva o HTML enxuto pelo `javascript_tool` em pedaços (menos de 40 KB por chamada), removendo `script`, `style` e `svg`.

## Ciclo por tela
Repita em cada tela nova e em cada variação:
1. **Chegar**: navegue ou clique (por ref ou por `__acs.click('Próximo')`). Anote a URL (sem query string).
2. **Injetar** o helper (`scripts/capture-helper.js`, arquivo inteiro como `text` do `javascript_tool`). Navegação de página inteira apaga o helper: injete de novo.
3. **Esperar**: `await __acs.ready()` espera o "Carregando" sumir e o tamanho do HTML estabilizar.
4. **Inventariar**: `__acs.inventory()` devolve campos (rótulo, obrigatório, opções de select, marcado), botões (com sinal de risco), modais, títulos. Não devolve valores digitados.
5. **Salvar**: `await __acs.saveWhenReady('NN_etapa_variante')` grava o HTML em Downloads. Por padrão sai **redigido**: `value` longo de input hidden, meta csrf/token e nonce viram `[REDACTED]`, e CPF/CNPJ/e-mail/JWT viram `<CPF>`, `<CNPJ>`, `<EMAIL>`, `<JWT>`. `{raw:true}` desliga isso (só com dado de teste).
6. **Varrer variações**: `await __acs.sweep('radio' | 'checkbox' | 'select', {prefix:'NN_nome', select?})` aplica cada opção, espera, salva um HTML por opção, informa **campos que apareceram ou sumiram** e restaura o estado. Se a URL mudar no meio (opção que envia ou navega), ele **para** e avisa; em portal que envia ao mudar a opção, não varra: teste a opção a mão e pergunte. Mudou data, valor ou modo? Salve de novo.
7. **Anotar** as regras observadas no `REGRAS_E_DESCOBERTAS.md` (ver checklist em `references/modelos.md`).
8. **Avançar** só por botões de navegação. Diga ao usuário, em uma linha, em que tela está e o que descobriu.

Nomes de arquivo: `NN_etapa_variante.html`, `NN` crescente, só letras, dígitos, `_` e `-`. Mantenha numeração estável para o índice.

## Descobrir regras (o que vale ouro)
Além do HTML, procure e registre, com marca **[observado]**, **[inferido]** ou **[a confirmar]**:
- O que **condiciona** o quê: campo que aparece/some por seleção, data, valor, perfil.
- **Mensagens de validação**, textos de ajuda, avisos, modais e suas opções.
- **Cálculos automáticos** (prazos, totais, deduções): anote a fórmula aparente e os números de teste, rotulados como simulação.
- **URLs diretas** por etapa: teste se pular etapa funciona e se o estado fica no servidor (sessão) ou no cliente.
- **Rede**: `read_network_requests` mostra endpoints e o formato das chamadas. Registre rota e método; nunca grave tokens, cookies ou corpo com dado pessoal.
- Tempos de carga, `ids` ofuscados (use rótulo/posição para localizar), campos obrigatórios, limites (máximos, mínimos, formatos).
- O que **não** foi mapeado e por quê.

## Armadilhas já vistas
- **Capturar cedo demais** gera HTML vazio (poucos KB). Use `ready()` e confira o tamanho; recapture se vier minúsculo.
- O helper some a cada navegação completa. Páginas assíncronas (SPA) mantêm.
- Várias capturas seguidas pedem permissão de "downloads múltiplos" na primeira vez; o `sweep` já espaça os downloads.
- Nomes repetidos viram `nome (1).html`: depois, fique com a versão **maior** e apague a incompleta.
- A ferramenta de JavaScript do Chrome **bloqueia** saída com cookie, token ou query string: não dependa disso para ler URLs com parâmetros.
- O estado do fluxo pode ficar **na sessão**: ao terminar, avise o usuário se sobrou fluxo em andamento (não envie nada).
- A sessão pode mudar de perfil/módulo sozinha: reconfirme o cabeçalho de tempos em tempos.
- Campos escondidos (`display:none`) vêm no HTML: por isso a varredura de variações é essencial.
- O HTML salvo é o do documento principal: conteúdo de `iframe` e de shadow DOM fechado **não** vem. Se a tela estiver num iframe, abra o endereço dele ou registre a lacuna em "não mapeado".
- "Carregando" só conta como espera se for uma linha curta de aviso; se a página nunca estabilizar, `ready()` devolve `ok:false` depois do timeout e a captura sai mesmo assim: confira o tamanho.

## Entrega
1. Monte a pasta `<site>-mapa/`: HTMLs (sem duplicatas incompletas), `INDEX.md`, `REGRAS_E_DESCOBERTAS.md` (modelos em `references/modelos.md`). Compacte em `.zip` e envie com `SendUserFile`.
2. **Dados pessoais**: o helper já redige tokens ocultos e mascara CPF/CNPJ/e-mail/JWT, mas **nomes, endereços, valores e outros textos reais continuam** nas capturas de contas reais. Antes de compartilhar, rode a skill `ac-personal-data-remover` (`audit`) na pasta e trate os achados. **Nunca** commite as capturas em repositório.
3. Resuma ao usuário: telas e variações mapeadas, as 3 a 5 regras mais importantes, o que ficou de fora, e o que sobrou em andamento no site.

## Quando o site não é um wizard
Para sites de navegação livre (catálogo, painel), troque "etapa" por "página": mapeie as rotas principais, os filtros/ordenações (varra com `sweep`), os formulários, as chamadas de rede e as regras de paginação, busca e permissão.
