---
name: "ac-marketplace-lister"
description: "Cadastra, edita preço/descrição e renova anúncios no Facebook Marketplace e OLX via Claude in Chrome (PT-BR). Use para anunciar, republicar, renovar ou editar itens à venda."
metadata:
  category: ads
  visibility: private
  version: 0.1.1
---

> **Fonte da verdade:** esta skill vive no repositório `ac-skills` (`skills/ads/ac-marketplace-lister/`). Nunca edite a cópia instalada no agente: altere no repo, commite e rode `acs update`.

# Marketplace Lister

Opera o navegador real e logado do usuário ({{AC_USER_NAME}}) com Claude in Chrome para criar, editar, renovar e remover anúncios no Facebook Marketplace e OLX. Responder em PT-BR. O DOM das plataformas muda: localizar campos por texto/label (`find`/`read_page`), nunca por classes.

## Regras fixas do usuário
- **Local (bairro)**: TODA descrição deve mencionar o bairro: **{{AC_BAIRRO}}, {{AC_CIDADE}}** (ex.: "Retirada no bairro {{AC_BAIRRO}}, em {{AC_CIDADE}}"). Vale também ao editar anúncios antigos sem essa menção. No FB, o campo "Localização" também vai para {{AC_BAIRRO}}.
- **Pagamento** (nunca perguntar): "Pix ou cartão em até 12x (taxa da maquininha por conta do comprador)".
- **Produto de marca/modelo**: pesquisar specs na web e enriquecer a descrição. Marca/modelo desconhecidos: deixar o campo vazio e avisar, não inventar.
- **Preço relativo ao custo** ("metade do que paguei", sem valor): se o print/dado não mostrar o preço pago, pesquisar o preço do mesmo produto novo (WebSearch: Magalu, Mercado Livre, Zoom/Buscapé; preferir preço no Pix), calcular o total pela quantidade, aplicar a fração pedida, anunciar e mostrar a conta (preço unitário × quantidade = total → fração pedida). Só perguntar o valor pago se a pesquisa não achar referência; avisar que o preço foi estimado e deixar o usuário corrigir.
- **Preço inicial não informado**: pesquisar o preço médio na web e usar **70% dele (média −30%)**, mostrando a referência. Atenção: item USADO (principalmente de bebê) costuma vender por 40-50% do novo; preferir referência de anúncios usados da região e avisar se −30% do novo parece alto. **Reduções posteriores** (usuário pede para baixar sem valor) seguem **15%**, ou o valor que ele der; cortes abaixo de ~20% quase não mudam a conversão: avisar.
- **Descrição**: parágrafos curtos (características, estado, motivo da venda, incluso/brinde, local, pagamento, CTA). Nunca "negociável" no título. Sem motivo da venda: perguntar uma vez (ou usar "não uso mais" e avisar). Título: Produto + Marca/Modelo + Condição + Diferencial. Não afirmar "funcionando" sem o usuário dizer.
- **Fotos**: SUBIR AS FOTOS ANEXADAS NA CONVERSA com `file_upload` (ver "Upload de fotos" abaixo); não pedir ao usuário para anexar manualmente. Só pedir se ele não tiver mandado fotos ou se o upload falhar (ver plano B). Escolher a capa (produto inteiro, de frente, bem iluminado), descartar fotos escuras/borradas e avisar quais ficaram de fora. Só com fotos de catálogo, declarar na descrição.
- **Nunca pagar** pacotes/destaques/frete da OLX nem turbinar no FB sem pedido explícito.
- **Grupos do FB permitidos** (etapa de audiência): {{AC_FB_GRUPOS}}. Não marcar outros.
- **Excluir/remover**: "remover" = excluir só quando o usuário diz explicitamente; o menos destrutivo é "Marcar como vendido". Exclusão é definitiva: confirmar o item antes (ver "Marcar como vendido / Excluir"). Se não se sabe onde vendeu, responder "Prefiro não responder" na pesquisa.

## Fluxo de criação
1. Coletar dados; perguntar só o essencial, não inventar.
2. Preencher sem publicar, conferindo cada valor; subir as fotos (`file_upload`); screenshot; apresentar preço com referência e dúvidas em aberto (sem fotos anexadas: pedir).
3. Confirmação explícita antes de publicar (público/irreversível; não pular). Na OLX a confirmação vem ANTES do "Continuar" da etapa do preço, que já insere o anúncio.
4. Reportar resultado. Rascunho de FB NÃO persiste se a aba for fechada: avisar que o anúncio só existe depois de publicado.

Limites: FB título ~100, descrição ~9000; OLX título 70-90, descrição ~5000, até 6 fotos no fluxo atual.

## Ferramentas (Claude in Chrome)
- Schemas deferidos: carregar via ToolSearch em uma chamada só. O grupo de abas muda entre sessões: chamar `tabs_context_mcp` com `createIfEmpty` primeiro. `navigate` nunca dentro de `browser_batch`; JS que navega dá "Inspected target navigated".
- Em viewport muito largo as screenshots ficam pequenas: usar `zoom`, ou `find` + clique por ref.
- Sempre verificar o valor aplicado via `javascript_tool`. `form_input` não é confiável em campos React: clicar + digitar, ou setter nativo (`HTMLInputElement`/`HTMLTextAreaElement` prototype) + eventos `input`/`change`.
- Não logado no FB/OLX: pedir login ao usuário. Captcha/2FA: parar e pedir.
- Uma aba por formulário em paralelo. Fechar (`tabs_close_mcp`) as abas criadas na tarefa agendada ao terminar; ao criar anúncio com o usuário presente, deixar a aba aberta até ele conferir.
- Trechos JS prontos (descrição via setter, ler lista, checar menu, conferir publicação): `scripts/fb-snippets.js`.

## Upload de fotos
O Claude (nuvem) controla o Chrome do usuário via extensão e consegue enviar as fotos anexadas na conversa direto ao `<input type=file>` do formulário, sem abrir o seletor nativo:
1. Fotos anexadas ficam em `/mnt/user-data/uploads/<id>-image.jpg` (o caminho aparece na mensagem). Conferir tamanhos com `ls -l`: **máx. ~3,8 MB por chamada**. Se o total passar, o PADRÃO é resolver sozinho, sem perguntar e sem perder qualidade primeiro: copiar `scripts/prepare_photos.py` para o workspace e rodar `python3 -I <workspace>/prepare_photos.py <workspace>/fotos <fotos na ordem>` (a pasta de saída não pode ser a das originais; requer Pillow); ele mantém os originais, agrupa em lotes ≤3,6 MB (cada lote = uma chamada de `file_upload`, na ordem; o Facebook acumula até 10 fotos) e só recomprime uma foto isolada que passe do limite (JPEG q95→90→85, depois lado maior 3000→2400 px). Os arquivos de saída precisam ficar no diretório de trabalho do Claude, de onde o `file_upload` aceita ler. Não enviar o print do anúncio de referência (Shopee etc.) como foto.
2. Achar o input: `read_page` com filtro `interactive` e pegar o ref do `button ... type="file"` (no FB costumam ser 2; qualquer um serve). **NÃO clicar** no botão "Adicione fotos": abre o diálogo nativo, que não dá para controlar.
3. Chamar `file_upload` **sozinha** (nunca dentro de `browser_batch`) com `origin` = a origem da página aberta (no FB, `https://www.facebook.com`), `ref` e `paths` na ORDEM desejada (a primeira vira capa).
4. Esperar ~3 s, rolar o painel esquerdo ao topo e conferir "Fotos N/10" e as miniaturas por screenshot.
`upload_image` NÃO serve (só aceita screenshots do próprio Chrome, não fotos do usuário). Plano B se `file_upload` falhar: computer use no PC do usuário (diálogo do SO) ou pedir ao usuário que anexe. OLX: mesmo método (até 6 fotos), ainda não testado.

## Facebook Marketplace
- Criar: `facebook.com/marketplace/create/item`. Título e preço: clicar o ref e digitar. Descrição: primeiro `textarea` via setter nativo + eventos. Categoria: abrir o combobox, `find` na opção e clicar (digitar vaza para outros campos). Artigos de bebê → "Bebês e crianças"; eletrodomésticos → "Utilidades domésticas"; informática/PC → "Eletrônicos e informática"; fechadura → "Ferramentas"; móveis → Casa e Jardim; piso/tapete infantil → "Bebês e crianças". Condição: "Usado — em boas condições" / "Usado — estado de novo". Extras: Marca (Bebês, Eletrônicos), Cor (Utilidades). Disponibilidade → **"Anunciar como item único"** (o padrão vem "Em estoque"; lote de várias unidades também é item único: pôr a quantidade no título). Etiquetas: clicar o campo, digitar, Return (5 tags). SKU vazio. **Localização**: triple_click, digitar "{{AC_BAIRRO}}, {{AC_CIDADE}}", `find` a sugestão e clicar. **Preferências de encontro**: marcar "Retirada" e "Encontro público". "Avançar" fica desabilitado até haver foto (as miniaturas levam ~3 s; conferir "Fotos N/10"). Marca desconhecida: deixar vazia. Conferir tudo com `javascript_tool` (comboboxes, checkboxes) + screenshot antes de avançar. **Etapa de audiência** ("Avançar" → `?step=audience`): só marcar os grupos permitidos que aparecerem na lista (nem todos aparecem: avisar quais faltaram); desmarcar/ignorar os demais; **"Postar"** publica (só após OK explícito). Confirmar: redireciona para `marketplace/you/selling` com toast; ler a lista por JS e checar o título com status "Ativo". Grupo privado pode exigir aprovação de admin.
- Lista: `facebook.com/marketplace/you/selling` (carrega aos poucos: rolar a página antes de ler; o texto traz status, preço e "N cliques no classificado").
- **Editar preço/descrição (tudo via JS)**: (1) navegar para a lista (recarregar SEMPRE entre anúncios; menu antigo abre o anúncio errado); (2) botão `[aria-label*="Mais opções para <título>"]` visível (há dois por item) com a sequência pointerover, pointerenter, pointerdown, mousedown, pointerup, mouseup, click; (3) `[role=menuitem]` que começa com "Editar"; (4) conferir título; (5) preço: input cujo valor começa com "R$", setter nativo + `input`/`change`; (6) clicar "Atualizar" pelo texto via JS e esperar ~4,5s (volta para a lista). Para a descrição, usar o setter do bloco 1 de `scripts/fb-snippets.js` antes do passo 6.
- **Renovar (verificável)**: abrir o "..." do item e clicar o menuitem "Renovar classificado" com **clique REAL** (`computer` por `ref`/coordenada). Clique JS no menuitem falha em silêncio na maioria dos itens. Sinal imediato: toast "Seu classificado foi renovado." (canto inferior esquerdo). A prova é o menu (ver "Conferência" abaixo). O aviso azul "Dica: Renovar seu classificado?" no card indica que NÃO foi renovado, mas a ausência dele não prova nada. A data "Anunciado em" não muda. O menu abre acima ou abaixo do botão: usar `find` para pegar o ref do menuitem. Ao final, recarregar e conferir o menu de cada item; nunca afirmar "renovado" sem essa checagem.
- **Procedimento validado**: recarregar a lista (`navigate`) → `find` "Mais opções para <título>" (itens abaixo da dobra: `scroll_to` antes) → `left_click` no ref do botão → `find` menuitem "Renovar classificado" → `left_click` no ref → esperar ~2 s e recarregar. Os refs mudam entre páginas e sessões: obter sempre com `find`. **Conferência**: reabrir o menu de CADA anúncio, esperar ~1,2 s (`await` no JS antes de ler; sem espera a leitura volta `undefined`) e ler o primeiro `menuitem`: "Renovar (N dias)" logo após o clique (N = 7) = renovado; "Renovar classificado" = ainda não.
- **"Renovar (N dias)" no menu = ainda NÃO liberado** (renovação só a cada 7 dias da última): não clicar; reportar quando libera (N dias). A janela conta a partir da hora da última renovação: se a tarefa cair antes de liberar, ajustar o cron no padrão de 7 dias; com horário definido pelo usuário, avisar e propor outro (não alterar sem pedido).
- **Se um anúncio não tiver o item "Renovar" no menu, ou estiver parado há muito tempo com ~0 cliques (renovar não ressuscita): NÃO insistir. Informar ao usuário e SOLICITAR autorização para recriar o anúncio (excluir o antigo + criar novo com título otimizado para busca e as mesmas regras), deixando o formulário preenchido, com as fotos, SEM publicar.** Só excluir depois da autorização, confirmando o item; publicar o novo exige a confirmação própria do fluxo de criação.
- **Diagnóstico de vendas**: ler os cliques da lista. 0-2 cliques após semanas = problema de alcance/título/foto (recriar), não de preço; muitos cliques sem venda = preço/descrição. O FB não mostra mensagens nessa tela.
- **Marcar como vendido / Excluir**: menu "..." do item → "Marcar como vendido" ou "Excluir classificado"; ambos abrem pesquisa "Você vendeu esse item?" (escolher "Prefiro não responder" → Avançar). O diálogo de exclusão pode não mostrar o nome do item: abrir o menu a partir da linha correta. O chat do Messenger flutuante é ruído.

## OLX
- Criar: `olx.com.br/anuncio/inserir` redireciona para a home: usar "Anunciar grátis" ou `www2.olx.com.br/desapega`. Banner de cookies pode bloquear: "Editar preferências" → "Rejeitar". Fluxo: Produtos → título → fotos (até 6; ver "Upload de fotos") → características (IA preenche modelo errado; dropdown de modelo pesquisável, "OUTROS" funciona; clicar no texto da opção, não na borda esquerda) → descrição (substituir o texto da IA via setter) → preço (campo mascarado; digitar só os números). **"Continuar" na etapa do preço JÁ INSERE o anúncio: screenshot e confirmação explícita ANTES de clicar.** Depois: páginas olx-pay (Garantia OLX; "Entregar grátis pela OLX" vem marcado; se oferecer frete pago pelo vendedor: escolher "Não, obrigado" e responder "Prefiro tentar vender sem oferecer frete grátis"; confirmar endereço) → destaques: radio "Anunciar sem destacar" (ou "Continuar sem destacar" na edição) com clique real + "Finalizar anúncio". Ler URL olx-pay por JS é bloqueado: usar `get_page_text`/screenshot. O bairro vem do CEP do perfil: avisar se divergir de {{AC_BAIRRO}}.
- Lista: `conta.olx.com.br/anuncios/publicados` e `/expirados`.
- Editar: "Editar" (clicar o `<a>` via JS isolado) → `www2.olx.com.br/desapega?...o=myads-edit` → alterar → "Editar anúncio" → destaques: "Continuar sem destacar" → "Finalizar edição". Mostrar "de → para".
- **Renovação**: anúncio ativo só tem "Destacar" (pago); expirado exige pacote pago. Sem pagar: propor anúncio novo (só criar se o usuário pedir, com a mesma confirmação antes de inserir).

## Edição/renovação em lote
Listar → ler preço atual e cliques → aplicar mudanças → renovar (cliques reais) → conferir pelo menu. Relatório final: valores finais por plataforma, anúncios ausentes/expirados/sem opção de renovar (propor recriação) e divergências de preço FB × OLX.

## Renovação automática (tarefa agendada) — SEMPRE
O FB só permite renovar 7 dias depois da publicação ou da última renovação. **Toda vez que um anúncio for criado/publicado ou renovado, garantir que existe uma tarefa agendada de renovação para ele**, criando-a por padrão, sem perguntar (`requires_local_device: true`, notificação push).

- **Padrão: 7 dias após a publicação.** Cron semanal no dia da semana da publicação, 1 h depois da hora publicada, em `CRON_TZ=America/Sao_Paulo` (ex.: publicado terça 10:20 → `20 11 * * 2`; se passar da meia-noite, avançar o dia). Nome: "Renovar anúncios Marketplace - <dia da semana>". Anúncios publicados no mesmo dia dividem a tarefa, com o horário do último.
- **Manter os 7 dias**: depois de renovar, a própria tarefa ajusta só o seu cron (`update_trigger`) para o dia e a hora da renovação + 1 h; sem isso, a execução seguinte chega minutos antes de liberar.
- **Horário definido pelo usuário** (ex.: "todo domingo às 8h"): seguir o dele, em uma única tarefa "Renovar anúncios Marketplace" para todos os anúncios, sem autoajuste.
- **Sem duplicar**: antes de criar, procurar pelo nome com `list_triggers`; se já existe uma que cobre o anúncio, não criar outra.
- **Prompt da tarefa** (se não existe): carregar este skill, abrir `facebook.com/marketplace/you/selling`, rolar a lista, abrir o menu de cada anúncio ativo e renovar com clique real os que mostram "Renovar classificado", conferir recarregando e reabrindo o menu. NÃO publicar (a não ser que o usuário tenha mandado publicar), recriar, excluir, marcar como vendido, alterar preço/descrição, pagar/turbinar nem mexer na OLX (renovar lá é pago); NÃO criar tarefas agendadas nem alterar nada além do próprio cron, e só no padrão de 7 dias. Reportar renovados, ainda não liberados, falhas/candidatos a recriar (0-2 cliques) e problemas (login expirado, Chrome/PC desligado).

Informar o usuário em uma linha que o agendamento existe.

## Riscos
Formulários mudam: se um campo esperado não aparecer, pare, mostre o que vê e pergunte. Rankeia melhor: responder rápido, anúncio completo, renovar a cada ~7 dias, primeira foto como capa.

## Novas plataformas
Documentar fluxo, limites e armadilhas neste formato; o fluxo geral (coletar → preencher → screenshot → confirmar → publicar) é genérico.