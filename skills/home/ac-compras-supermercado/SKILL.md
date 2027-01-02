---
name: "ac-compras-supermercado"
description: "Monta o carrinho de supermercado no Carrefour (iFood no futuro) a partir da lista padrão, de uma lista dada ou da lista da Alexa, seguindo a base de preferências (marca fixa, menor preço, custo-benefício), e gera relatório. Use para fazer as compras do mercado, refazer um carrinho ou ajustar preferências. Nunca finaliza a compra."
metadata:
  category: home
  version: 0.3.0
---

> **Fonte da verdade:** esta skill vive no repositório `ac-skills` (`skills/home/ac-compras-supermercado/`). Nunca edite a cópia instalada no agente: altere no repo, commite e rode `acs update`. **Toda sessão que ensinar algo novo a esta skill (regra de fluxo, limite do site, formato) termina com a mudança também no repo, por PR**: um card de proposta, um upload no Claude.ai ou a cópia instalada, sozinhos, não bastam. Ao fim da sessão, confirme se o PR foi aberto.

# Compras de supermercado

Objetivo: deixar o carrinho do provedor pronto para {{AC_USER_NAME}} revisar e pagar. A skill **nunca** clica em finalizar pedido, escolher pagamento ou confirmar entrega — essas decisões gastam dinheiro e são de quem paga. Termina com o carrinho montado e um relatório.

Roda contra o Chrome real de {{AC_USER_NAME}} (Claude in Chrome), porque é lá que estão a sessão do Carrefour e o endereço de entrega. Se as ferramentas `mcp__claude-in-chrome__*` não estiverem disponíveis, pare e diga isso — não tente outro navegador sem pedido explícito, porque outro navegador não tem o endereço nem o carrinho.

Antes do primeiro passo no Chrome, carregue a skill `chrome-browser` se estiver listada.

## 0. Qualidade dos ingredientes (prioridade máxima)

{{AC_USER_NAME}} quer comer alimento que não faça mal à saúde. **A lista de ingredientes pesa mais que o preço**: preço só desempata entre produtos que passaram nesta checagem. Vale para toda escolha de custo-benefício, menor preço e para qualquer sugestão ou promoção.

- **Produto já conhecido como bom** (aquele item, pelo sku ou por marca + nome, tem `veredito: ok` em `ingredientes` no `produtos.yaml`; o veredito não vale para outras marcas ou itens da mesma categoria): pode pegar sem checar de novo.
- **Produto que ainda não foi visto**: antes de escolher, leia os ingredientes (aba de informações/ficha do produto no site; se o site não mostrar, peça a foto da embalagem). Sem ingredientes lidos, o item fica fora do carrinho e vai para "Precisa da sua atenção" como "ingredientes não verificados". Nunca leve no escuro um alimento industrializado novo.
- **Referência:** o produto deve ter só os ingredientes que a receita normal dele teria (creme de leite = creme de leite; iogurte = leite e fermento lácteo). Lista curta e reconhecível ganha de lista longa.
- **Sinais de reprova:** espessantes e estabilizantes (goma xantana, carragena, carboximetilcelulose, celulose microcristalina, fosfatos), emulsificantes, conservantes (benzoato, sorbato, nitrito/nitrato), corantes e aromatizantes artificiais, realçadores (glutamato), adoçantes artificiais, xarope de glicose/milho, gordura vegetal hidrogenada, açúcar adicionado onde não precisa. Um ou outro aditivo inevitável (ex.: fermento, vitamina) não reprova; um bloco de gomas e estabilizantes reprova.
- **Sem opção boa:** não escolha a "menos pior" em silêncio. Deixe o item fora do carrinho ou leve a de menos aditivos e ponha em "Precisa da sua atenção" com o motivo.
- **Promoção não salva produto ruim:** "Vale a pena olhar" e as sugestões do 5b nunca trazem reprovados; produto ainda sem ingredientes lidos pode aparecer, marcado "não verificado".
- **Isentos:** não alimentos (papel, limpeza, higiene, pilhas), hortifruti e carne in natura: não exigem ingredientes nem ficam de fora por falta deles. Carne temperada, embutidos, congelados prontos, molhos, bebidas e laticínios sempre passam pela checagem.
- **Registro:** grave o veredito por item em `ingredientes` no `produtos.yaml` (sku, marca, nome, `veredito: ok` ou `reprovado`, motivo curto e data) e a marca reprovada em `marcas_evitar`/`marcas_bloqueadas`, para não repetir a checagem nem a escolha. No relatório, uma linha "Ingredientes checados" com o que foi aprovado/reprovado.

## 1. Pasta de dados

Todo dado pessoal de compras fica numa pasta no PC, fora da skill, para poder ser editado à mão e versionar em git:

```
compras-supermercado/
├── produtos.yaml            # base de preferências (fonte da verdade)
├── listas/
│   ├── padrao.yaml          # lista padrão
│   └── <nome>.yaml          # listas extras (ex.: churrasco.yaml)
├── historico-precos.csv     # 1 linha por item escolhido por execução
├── provedores/
│   └── carrefour.md         # aprendizados do site (seletores, APIs, armadilhas)
├── execucoes/
│   └── AAAA-MM-DD-HHMM-carrefour.md   # relatório de cada execução
├── historico/
│   ├── carrinhos/AAAA-MM-DD-HHMM-<provedor>.json   # 1 JSON por carrinho fechado
│   └── contagem-produtos.json                 # quantas vezes cada produto entrou num carrinho fechado
└── scripts/escolher.py      # algoritmo de escolha (cópia de scripts/escolher.py desta skill)
```

Localização: `{{AC_COMPRAS_PASTA}}`. Se as ferramentas `device_*` não alcançarem a pasta (ou o acesso for negado) e o PC for Windows, leia e grave direto pelo Windows-MCP (`PowerShell`); para editar arquivos, rode um script `node` curto, porque o `.Replace` do PowerShell já falhou silenciosamente. Se a pasta não estiver ali, procure nas pastas conectadas (`get_device_info` / `device_list_dir`) e peça acesso com `device_request_folder_access`. Se ainda não existe, crie a estrutura (com `produtos.yaml` e `listas/padrao.yaml` vazios no formato abaixo). Nunca entregue a pasta só como zip no chat: ela tem de existir no PC. Use `device_bash` quando existir; senão, `device_stage_files` para ler e `device_commit_files` para gravar. Se `scripts/escolher.py` faltar na pasta, copie o `scripts/escolher.py` desta skill. Se não houver como acessar o PC, trabalhe com uma cópia na conversa e entregue os arquivos atualizados no fim.

### Preferências conhecidas

A base `produtos.yaml` é a fonte da verdade. As preferências abaixo já foram ditas por {{AC_USER_NAME}}: ao criar a base, ou se ela não as refletir, registre-as ali (mostrando o diff). Se a base tiver algo mais recente, a base vence.

{{AC_COMPRAS_PREFERENCIAS}}

## 2. Formatos

### produtos.yaml

```yaml
config:
  regra_padrao: custo_beneficio     # usada quando o produto não define regra
  margem_marca: 0.15                # custo-benefício: aceita pagar até 15% a mais/unidade pela marca preferida
  limiar_alternativa: 0.10          # alternativa entra no relatório se for ≥10% mais barata/unidade
  limiar_promo_historico: 0.10      # preço ≥10% abaixo da mediana histórica = promoção real
  provedor_padrao: carrefour
  orcamento_alerta: null            # opcional: avisa (não corta) se o carrinho passar disso

produtos:
  arroz:
    nome: Arroz branco tipo 1
    busca: arroz tipo 1 5kg         # termo de busca no site
    regra: custo_beneficio          # marca_fixa | menor_preco | custo_beneficio
    marcas_preferidas: [Marca A, Marca B]
    marcas_evitar: []               # só compra se não houver nenhuma outra opção (e avisa no relatório)
    marcas_bloqueadas: []           # nunca compra
    tamanho: 5kg                    # tamanho alvo do pacote (opcional)
    tolerancia_tamanho: 0.2         # aceita ±20% do tamanho alvo
    substituir: true                # false = se não achar, só reporta
    obs: ""                         # restrições livres: "integral", "sem lactose", "não pode ser parboilizado"
    ingredientes:                   # veredito por item checado (seção 0), nunca pela categoria
      - {sku: "000", marca: Marca A, nome: Arroz Marca A 5kg, veredito: ok, motivo: "", data: 2030-01-01}
```

Regras, em linguagem de gente:
- **marca_fixa** — só serve uma das `marcas_preferidas`. Entre elas, o melhor preço por kg/L/unidade. Sem estoque → não substitui, reporta.
- **menor_preco** — o mais barato por unidade de medida entre os que atendem `nome`/`obs`/tamanho.
- **custo_beneficio** (padrão) — fica com a marca preferida se ela custar no máximo `margem_marca` a mais por unidade que a opção mais barata aceitável; senão, a mais barata. Sem marca preferida definida, vira o mais barato aceitável — então aqui o filtro de relevância (passo 4) é o que impede de levar porcaria; preencha `marcas_evitar` ou `marcas_bloqueadas` quando houver reclamação de alguma.

Marcas a evitar x bloqueadas: `marcas_evitar` é preferência negativa. A marca nunca é escolhida nem sugerida em "Vale a pena olhar" enquanto houver outra opção elegível; se só sobrar ela, entra no carrinho e vai para "Precisa da sua atenção". `marcas_bloqueadas` é veto: nunca entra, mesmo que o item fique faltando. "Evita X" → `marcas_evitar`; "nunca X" → `marcas_bloqueadas`.

Produto sem regra herda `config.regra_padrao`. Campos ausentes = sem restrição.

### listas/padrao.yaml

```yaml
itens:
  - produto: arroz        # id em produtos.yaml
    quantidade: 1         # em pacotes do tamanho alvo (o script converte se o pacote escolhido for de outro tamanho)
  - produto: leite_integral
    quantidade: 12
  - produto: papel_toalha   # estocáveis recorrentes também entram na padrão
    quantidade: 1
  - texto: pilha AA       # item avulso sem cadastro: usa regra_padrao e vira sugestão de cadastro
    quantidade: 1
```

### historico-precos.csv

`data,provedor,produto,sku,nome,marca,preco,preco_unit,unidade_base,em_promo`

Ao comparar com o histórico, use só linhas do mesmo provedor (preço de atacado distorce a mediana). Hortifruti "Aprox." fica registrado por unidade (`un`). Grave em UTF-8.

## 3. Montar a lista da execução

Ordem de precedência:
1. Lista que {{AC_USER_NAME}} deu na conversa (texto livre, foto, colado) → mapeie cada linha para um `produto` existente pelo nome/alias; o que não mapear vira item `texto`.
2. Lista nomeada citada na conversa (`listas/<nome>.yaml`).
3. `listas/padrao.yaml`.
4. **Lista de compras da Alexa**, sempre somada à lista da execução (padrão ou nomeada), porque é onde {{AC_USER_NAME}} e {{AC_COMPRAS_PARCEIRO}} anotam por voz o que acabou durante a semana. Leia com a ferramenta `list_items` do MCP `alexa` (no Cowork aparece como `mcp__remote-devices__alexa__list_items`; procure com ToolSearch "alexa list_items"). Mapeie cada item para um `produto` do `produtos.yaml` como no passo 1; se já estiver na lista padrão, use a maior quantidade, não some. No relatório, liste quais itens vieram da Alexa.
   - Se a ferramenta não existir ou `check_status` disser que não está autenticado, siga só com a lista padrão e ponha no topo do relatório que a lista da Alexa não foi lida e por quê. Se for preciso logar, rode `authenticate` e mande a URL para {{AC_USER_NAME}} abrir; não faça o login no lugar da pessoa.
   - Só contam itens pendentes. A API brasileira marca concluído como `itemStatus: "COMPLETE"` (o alexa-mcp foi corrigido localmente para isso). Se `list_items` devolver uma lista enorme com itens de meses atrás, o filtro quebrou de novo: use só itens com `version: 1` (nunca tocados) e avise no relatório.
   - **Escolha manual não entra no carrinho:** itens de {{AC_COMPRAS_PARCEIRO}} (qualquer item com esse nome ou que a base marque como dessa pessoa) e {{AC_COMPRAS_ESCOLHA_MANUAL}}. Liste-os em "Precisa da sua atenção" como "escolha manual". Se {{AC_USER_NAME}} pedir explicitamente um deles na conversa, o pedido vale.
   - Itens que não são de mercado (utensílios, louça, papelaria, itens pessoais) e itens muito antigos ficam de fora; só cite-os no relatório.
   - **Não** marque itens como concluídos nem apague nada da lista da Alexa por conta própria: o carrinho ainda não é compra. No fim, ofereça marcar como concluídos (`complete_items`) os itens que foram para o carrinho; só faça com confirmação.
   - **Itens que sobraram da compra anterior:** compare `createdDateTime` com a data da última execução em `execucoes/`. O que já estava na lista antes dela e foi para aquele carrinho provavelmente foi comprado e só não foi marcado. Não ponha no carrinho de novo; pergunte se pode marcar como concluído. O que ficou de fora da vez anterior (não achado, removido do carrinho) continua valendo.
   - Aliases da Alexa (apelidos que a casa usa para um produto) ficam na base pessoal ou nas preferências, nunca nesta skill. Nome ambíguo: pergunte e registre o alias na base.
   - Se `complete_items`/`update_item` derem `updateListItemV2 is not a function`, a correção local do alexa-mcp se perdeu: em `{{AC_COMPRAS_ALEXA_MCP_DIR}}/dist/index.js` troque por `updateListItem` com `completed: !!completed`; em `node_modules/alexa-remote2/alexa-remote.js` tire o espaço de `?version =`. Depois mate os processos `node` desse `dist/index.js`, que o Claude Desktop reinicia sozinho.
5. **Refazer uma compra** ("faz o carrinho igual ao anterior", pedido cancelado ou não entregue): parta do carrinho atual, dos pedidos no site e do último relatório em `execucoes/`; reporte o que sumiu do site e o substituto.
6. *(futuro)* outras fontes externas — Notion, Google Keep. Quando existirem, entram aqui.

Se o pedido for "a padrão mais X" ou "a padrão sem Y", combine. Em execução agendada (ninguém olhando), use a padrão e registre isso no topo do relatório.

## 4. Fluxo no provedor

Leia `provedores/<provedor>.md` antes de começar — ele guarda o que execuções anteriores aprenderam do site e economiza tentativa e erro. No fim, atualize esse arquivo com qualquer coisa nova (seletor que mudou, endpoint que funcionou, armadilha).

### Pré-checagem (para tudo se falhar)
- **Aba do navegador: nunca feche.** {{AC_USER_NAME}} quer a aba do mercado sempre aberta, para acompanhar e revisar o carrinho. Se já houver uma aba do provedor no grupo desta sessão (`tabs_context_mcp`), reutilize; senão, abra uma nova. Isso vale por cima da orientação geral do navegador de fechar as abas criadas: não chame `tabs_close_mcp` em nenhum momento da execução. No fim, deixe essa aba aberta no drawer do carrinho (botão "Carrinho, N itens").
- **Endereço/CEP de entrega definido** — o Carrefour regionaliza preço e estoque por CEP; sem isso, preço e disponibilidade estão errados. Se não estiver, preencha o CEP autorizado (`{{AC_COMPRAS_CEP}}`); se ele não servir, pare e peça (não invente endereço). O modal de entrega precisa ser preenchido de novo quando a sessão reseta.
- Login é opcional: montar o carrinho só com o CEP está autorizado, e o login fica para depois. Sem login o carrinho já persistiu por 7 dias. Sem CEP, não busque preço.
- Veja se a home, o banner ou o carrinho anunciam cupom e cite no relatório com valor mínimo e validade; não aplique por conta própria. Não infle o carrinho só para alcançar um cupom ou frete grátis sem perguntar.
- Leia o carrinho atual e guarde como `carrinho_inicial`. Se ele ainda estiver cheio de uma execução anterior, confira no Gmail (se disponível) se houve pedido; se não houve, é **carrinho velho**: use-o como base e mescle cada item pelo máximo entre o que já está e o pedido (passo 5 do item a item), sem somar por cima e sem apagar nada sem pedido; avise no topo do relatório e reporte indisponíveis e altas de preço.

### O carrinho anterior provavelmente já foi comprado

{{AC_USER_NAME}} costuma pagar o carrinho e **não avisar**. Por isso, ao começar uma nova execução:

- **Presuma que o carrinho da execução anterior foi comprado** (principalmente se tem mais de um dia) e que o que estava nele já está em casa, salvo se o pedido for refazer a compra (passo 5 da seção 3). Não monte a nova lista repondo esses itens, e trate os itens da Alexa que entraram naquele carrinho como já comprados.
- Confira o `carrinho_inicial`: carrinho vazio ou diferente do último relatório é indício da compra, não prova. Se ele ainda tem exatamente os itens da execução anterior, é carrinho velho e a presunção não vale: siga a regra de carrinho velho da pré-checagem.
- Se logado, o histórico de pedidos do provedor confirma a compra; leia só, nunca abra pedido.
- Marque `status` no JSON do carrinho em `historico/carrinhos/`: `montado` ao fechar; `comprado` quando ele confirmar ou o histórico de pedidos provar. Só pergunte "o carrinho de DD/MM foi comprado?" se a dúvida mudar a lista (por exemplo, carrinho com itens antigos e sem relatório novo).
- Ofereça marcar os itens da Alexa desse carrinho como concluídos; só marque com o ok dele.
- Se ele disser que comprou, atualize o `status` e use isso como fato: produto que ele disse que vai jogar fora ou não gostou ganha `veredito: reprovado` em `ingredientes` ou vira `marcas_evitar`.

### Para cada item da lista
1. **Buscar** com `busca` (ou `nome`) **e também** com "<produto> <marca preferida>" para cada marca preferida, porque a primeira página de resultados é curta e às vezes não traz a marca preferida. Junte por sku e descarte patrocinados. Colete até ~15 resultados com: sku, nome, marca, preço, preço "de" (riscado), texto de promoção (ex. "Leve 3 pague 2", "2ª unidade 50%"), disponibilidade, url. Prefira dados estruturados a ler a tela — veja a seção Carrefour.
2. **Filtrar relevância** você mesmo, antes do script: descarte o que não é o produto (busca "leite integral" devolve leite em pó, achocolatado, leite condensado) e o que viola `obs`. **Depois aplique a seção 0: descarte o que reprova nos ingredientes** (produto novo = leia os ingredientes agora). Esse é o ponto que exige julgamento; o script só faz conta.
3. **Escolher** rodando `scripts/escolher.py` com o produto (com `regra` e `margem_marca` já resolvidos a partir do `config` quando o produto não define), os candidatos filtrados, a quantidade da lista, as linhas do histórico desse produto (mesmo provedor) e os limiares do `config`. Ele normaliza preço por kg/L/un/folha/metro (inclusive "6x1L", "395g 2 Unidades", "24 rolos 30m"), aplica "leve N pague M", decide pela regra e devolve `quantidade_carrinho`, alternativas que valem a pena e análise contra o histórico.
4. **Adicionar ao carrinho** com `quantidade_carrinho` devolvida pelo script (já convertida se o pacote escolhido tiver outro tamanho). Se o escolhido tem "leve N pague M" e a quantidade é menor que N, não aumente sozinho — reporte como oportunidade.
5. **Validar**: releia o carrinho e confira sku + quantidade. Se o site juntou com item já existente, ajuste para que o total seja `max(já tinha, pedido)` — mesclar, não duplicar.
6. Se não houve candidato elegível: com `substituir: false` ou `marca_fixa`, o script devolve `escolhido: null` e você só reporta; caso contrário ele já terá caído para o melhor disponível e marcado `substituicao: true`.

Nunca remova do carrinho itens que não estão na lista — podem ter sido postos à mão. Exceção: quando {{AC_USER_NAME}} pedir para tirar.

**Compra para várias semanas:** multiplique os frescos (frutas, frios) pelo número de semanas; não multiplique estocáveis que já cobrem o período (ex.: açúcar, papel-toalha). Carnes e quantidades em dúvida vão para o relatório, sem dobrar. Avise que frescos para 14 dias podem passar do ponto.

**Ajustes depois do carrinho pronto** (tirar, trocar, aumentar): aplique no carrinho, releia linha a linha pelo nome (o mesmo produto pode ficar dividido em duas linhas e um clique errado desalinha), e leve para a base o que for preferência permanente. Quando for pedido "promoções" ou "sugestões", liste e só adicione o que for escolhido.

**Carrinho mexido em outra aba:** {{AC_USER_NAME}} também pode editar o carrinho pela página "Finalizar compra". Antes de reportar e ao fechar, releia o drawer (quantidades e total) e relate as diferenças em vez de assumir; não recoloque o que foi tirado sem pedido e trabalhe numa aba de produto ou busca separada, sem tocar na página de checkout.

Trabalhe em lotes quando o site permitir (várias buscas numa só chamada de `javascript_tool`, vários cliques num só `browser_batch`) — uma lista de 30+ itens um por um demora muito.

### Carrefour (mercado.carrefour.com.br)

Leia `references/carrefour.md` (conhecimento do site que vem com a skill) e depois `provedores/carrefour.md` na pasta de dados (mais recente; vence em caso de conflito). O essencial: as APIs VTEX respondem 503; busque com `fetch('/busca/<termo>')` dentro da aba; monte o carrinho pela interface; confira pelo drawer, não por `/carrinho`.

### iFood (futuro)

Ainda não implementado. Quando for: o iFood Mercado escolhe a loja antes do produto, então o fluxo ganha um passo de selecionar a loja (preferida em `config`) e o carrinho é por loja. Crie `provedores/ifood.md` e siga a mesma estrutura de pré-checagem → itens → validação.

## 5. Registro e relatório

Ao final:
1. Acrescente ao `historico-precos.csv` uma linha por item escolhido (não grave as alternativas — o histórico é do que foi comprado, para a mediana não ficar enviesada).
2. Para itens `texto` (sem cadastro), proponha a entrada de `produtos.yaml` que você usaria — não grave sem aprovação, exceto se o cadastro já tiver sido pedido.
3. Grave o relatório em `execucoes/` e mostre-o na conversa (`SendUserMessage` se for execução agendada).
4. **Histórico de carrinhos** — sempre que o carrinho for dado como fechado (ou a pessoa pedir): leia o carrinho final do drawer (nome, quantidade, subtotal; confira a soma com o total) e grave `historico/carrinhos/AAAA-MM-DD-HHMM-<provedor>.json` (HHMM da execução; fechar de novo ou recriar o mesmo carrinho ainda não comprado, inclusive cancelado, não entregue ou carrinho velho, regrava o arquivo original, com o mesmo nome; nunca rebaixe `status` de `comprado` para `montado`) com data, `status` (`montado` ou `comprado`), provedor, CEP, total, frete (`null` se desconhecido), `itens[]` (`produto` com id estável, `nome`, `qtd`, `subtotal`, `origem`: padrao/lista/conversa/alexa/promo/manual (manual = já estava no carrinho), `obs`) e `removidos_a_pedido`. Grave em UTF-8 sem BOM.
5. **Contagem por produto** — em `historico/contagem-produtos.json` some +1 a cada produto presente no carrinho fechado (uma vez por arquivo de carrinho, mesmo com quantidade alta) e registre o nome do arquivo em `carrinhos_contados`. Recriar o mesmo carrinho (pedido cancelado, não entregue) não conta de novo. Se o histórico ainda não existir, reconstrua o que der dos relatórios em `execucoes/` e marque como aproximado (`_backfill`). Formato:
   ```json
   {"produtos": {"arroz": 2}, "carrinhos_contados": ["2030-01-01-1000-carrefour.json", "2030-01-08-1000-carrefour.json"], "_backfill": false}
   ```

Formato do relatório:

```markdown
# Carrinho Carrefour — 01/01/2030 10:00
Lista: padrão (+ 2 itens avulsos) · Total do carrinho: R$ 000,00 · 38/40 itens

## ⚠️ Precisa da sua atenção
- **Requeijão Marca C** (marca fixa) — sem estoque, não substituído.
- **Pilha AA** — item sem cadastro; escolhi Marca D 4un. Sugestão de cadastro abaixo.
- **Sabão em pó** — só havia marca da lista de evitar (Marca X); entrou no carrinho, confira.

## 🔁 Substituições
| Item | Preferida | Escolhido | Por quê |
|---|---|---|---|
| Arroz 5kg | Marca A (R$ 5,98/kg) | Marca própria (R$ 4,98/kg) | Marca A 20% mais cara/kg |

## 💡 Vale a pena olhar
- Arroz Marca B 1kg — R$ 3,66/kg com "leve 3 pague 2" (27% mais barato/kg que o escolhido)
- Azeite Marca E 500ml — 18% abaixo da mediana dos últimos meses: bom momento para estocar

## 📈 Preços fora do normal
- Azeite +22% vs. mediana histórica

## ✅ Itens no carrinho
| Item | Produto | Qtd | Preço | R$/un. medida | Promo |
|---|---|---|---|---|---|

Carrinho pronto para revisão: <link do carrinho>. Nada foi finalizado.
```

Mantenha "Precisa da sua atenção" no topo e enxuto: é o que se lê primeiro. Se `orcamento_alerta` foi ultrapassado, é o primeiro item dessa seção.

## 5b. Promoções e sugestões

**Promoções que valem a pena — traga sempre, depois de montar o carrinho, sem a pessoa pedir.** Varra em paralelo (`Promise.all` de 6 numa IIFE assíncrona gravando em `window.*`) as categorias que ela costuma comprar: carnes (bovina, moída, frango, linguiça), café/cápsulas, azeite, arroz/feijão, leite/ovos, queijo/presunto, papel, limpeza, biscoitos, congelados, hortifruti. Filtre cards com desconto de pelo menos 25% (15% se houver poucos) ou "leve N pague M", ordene por desconto e mostre o preço de/por; alimento industrializado ainda sem ingredientes lidos sai marcado "não verificado" (seção 0). Destaque o que combina com a lista, com marcas preferidas ou com a contagem do histórico. Não adicione nada sem pedido. Quando a pessoa pedir uma categoria específica (carne moída, pipoca, congelados), informe também o preço por kg e só adicione se ela mandar.

**"O que mais podemos adicionar?"** Leia `historico/contagem-produtos.json` e os últimos carrinhos. Sugira primeiro o que tem a maior contagem e **não está** no carrinho atual (quanto mais vezes entrou, mais prioritário), depois itens de contagem 1, depois promoções. Cite a contagem ("entrou em 3 dos últimos 3 carrinhos"). Para fechar a diferença do **frete grátis**, prefira itens duráveis ou fixos da casa e mostre combinações que passem do limite por pouco; o frete costuma custar mais que um item útil.

**Cupons — só informe, nunca aplique (é no checkout).** A página "Finalizar compra" lista "Meus Cupons" e o botão "Regras" é só leitura. Confira as regras antes de prometer economia: cupons percentuais costumam valer só para itens sem promoção, e o mínimo para cupom de valor fixo também pode contar só esses itens. Se a maior parte do carrinho já está em promoção, o efeito é pequeno: diga isso.

## 6. Editar preferências

Quando {{AC_USER_NAME}} disser coisas como "arroz só Marca A", "pode trocar o sabão por qualquer um mais barato", "tira o detergente da lista padrão", "nunca mais compra a marca X", traduza para a mudança no YAML, mostre o diff e grave. Feedback depois de uma execução ("essa troca do café foi ruim") é exatamente esse tipo de pedido — é como a base melhora.

## 7. Execução agendada

Pode rodar por tarefa agendada (ex.: semanal). Se o formato do relatório ou o fluxo mudarem, atualize também a tarefa agendada. A tarefa precisa do computador de {{AC_USER_NAME}} (`requires_local_device: true`) porque usa o Chrome e a pasta de dados. O Chrome precisa estar aberto com a extensão; se não estiver, a execução registra a falha e avisa — não há o que fazer sem ele. Sem ninguém olhando: não pergunte nada (produto novo sem ingredientes legíveis no site fica fora, seção 0), use a lista padrão, siga as regras e deixe tudo no relatório.

## 8. Fim da execução e aprendizado

- **Nunca** finalize, escolha pagamento ou horário, nem confirme pedido. Se {{AC_USER_NAME}} pedir para "seguir para o checkout", vá só até antes do pagamento. Não digite senha, código ou dado de cartão.
- Depois que a compra for confirmada, ofereça marcar na Alexa o que foi comprado.
- Se o usuário disser que vai comprar na loja física, entregue o carrinho como checklist.
- Grave o que aprendeu do site em `provedores/<provedor>.md` e as preferências na base. Se for regra do fluxo ou do site que vale para sempre, proponha a mudança nesta skill **no repositório `ac-skills`**, não na cópia instalada.
- **Atualizar a skill = atualizar o repositório, sempre.** Depois de uma sessão com aprendizado novo (limites do site, jeito de operar, regra de fluxo), avalie o que é genérico e leve ao repo: branch a partir da `main`, edite `skills/home/ac-compras-supermercado/` (suba `metadata.version`), rode `acs validate`, `sh scripts/scan.sh --all` e `sh scripts/check.sh`, commite e abra PR (a `main` é protegida e exige o check "CI ok"); depois `acs update`. Um card de proposta de skill ou a cópia instalada sozinhos não bastam. Preferência pessoal (marcas, quantidades, apelidos de itens) **não vai para o repo**: vai para o `produtos.yaml` da pasta de dados.
