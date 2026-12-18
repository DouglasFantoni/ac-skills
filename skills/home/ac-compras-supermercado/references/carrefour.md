# Carrefour (mercado.carrefour.com.br): conhecimento do site

Confirmado em nov/dez 2026. Site muda: valide e anote novidades em `provedores/carrefour.md` na pasta de dados.

## Estrutura
- Headless (React Router). `/api/checkout`, `/api/catalog_system` e `intelligent-search` respondem 503: não perca tempo.
- O CEP regionaliza preço e estoque.

## Busca
- `fetch('/busca/<termo>')` dentro da aba e parse de `[data-testid=search-product-card]`. Rápido e não navega.
- O card pode ser o próprio `<a>`: teste `card.matches('a[href*="/produto/"]')` além de procurar o link dentro dele.
- O sku é o número no fim de `/produto/<slug>-<sku>`.
- Descarte "Patrocinado". A primeira página é curta: busque também "<produto> <marca>".
- Cerca de 40 buscas em sequência estouram o tempo: rode `Promise.all` em lotes de 6 numa IIFE assíncrona.

## javascript_tool
- A saída é truncada (já visto entre ~1000 e ~2000 caracteres): guarde em `window.__res` e leia em partes, ou imprima uma busca por vez.
- Screenshots já deram timeout repetido: prefira ler o DOM.

## Carrinho
- Na página do produto: "Adicionar ao Carrinho" e depois "+" no stepper, esperando 3 a 5 s entre cliques. O primeiro clique pode abrir o modal de CEP.
- Coordenadas são frágeis (dependem da viewport); localizar o botão pelo DOM é mais confiável. O botão "-" tem `svg[height="2"]`.
- Para ler a quantidade com zoom, tire o mouse de cima do stepper.
- Drawer: botão "Carrinho, N itens" no header (dá para clicar via JS). Em cada linha com input de quantidade, o último botão é o "+".
- `/carrinho` não é o carrinho (vira busca). O carrinho completo, com "Resumo da compra", fica em `carrinho.mercado.carrefour.com.br/checkout/cart`.

## Preços e estoque
- Itens "Aprox." mostram preço por kg junto do preço da unidade; isso não é preço "de".
- Desconto progressivo ("a partir de N unidades") só se aplica no carrinho ou aparece como preço do degrau no card.
- Itens pesados podem ter limite de unidades por pedido, e o valor final varia com o peso.
- "Indisponível para este endereço" tira o item do total: confira o total e o mínimo de frete grátis depois.
- Produto pode sair do site entre execuções.

## Login e checkout
- Login: `www.carrefour.com.br/auth/start/navfood?returnUrl=...`.
- O popup do login com Google pode abrir fora do navegador controlado: deixe a aba na tela de login para a pessoa clicar.
- O checkout pede e-mail; horários de entrega só aparecem depois de login e endereço.

## Cupons
- O carrinho mostra quanto falta para o cupom do site; o campo de código fica no carrinho, em "Adicionar".
- Cupons de sites externos costumam estar vencidos ou ter mínimo alto: confirme antes de recomendar.

## Operação do carrinho (aprendido em dez/2026)
- **Mexido em paralelo:** a pessoa também edita o carrinho na página de checkout (`carrinho.mercado.carrefour.com.br/checkout/cart`); quantidades e itens podem mudar entre uma chamada e outra. Releia o drawer antes de reportar e não toque nessa aba.
- **Aba/grupo:** se `tabs_context_mcp` disser que o grupo não existe mais, use `createIfEmpty: true`; o carrinho continua na sessão (cookie). Se uma ação avisar que o site da aba mudou, releia as abas e repita.
- **Stepper:** em `/produto/<slug>` o `input` numérico fica dentro de um bloco; `input.parentElement.parentElement.querySelectorAll('button')`: o primeiro é "-" (com quantidade 1 ele remove o item) e o último é "+". Espere ~4,8 s entre cliques e faça no máximo ~8 cliques por chamada de `javascript_tool` (timeout de 45 s). `navigate` + JS de adicionar cabem juntos num `browser_batch` com vários produtos.
- **Limites por item:** alguns produtos travam a quantidade (ex.: pão francês em 5, uma sobrecoxa temperada em 2, mensagem "Limite de itens atingido"). Complete com uma variante equivalente do mesmo tipo e reporte.
- **Drawer:** "Carrinho, N itens" mostra "Total (sem frete)" e "Faltam só R$ X para ganhar frete grátis" ou "Você ganhou frete grátis!" (limite visto: R$ 350). Leia só texto curto.
- **Saída bloqueada:** respostas do `javascript_tool` com HTML, cookie ou query string voltam como `[BLOCKED]`; devolva só texto curto.
- **href completo:** o slug truncado de um card não navega; guarde o href inteiro (`/produto/<slug>-<sku>`).
- **Cupons:** "Meus Cupons" fica no checkout, com botão "Regras" (só leitura). Cupons percentuais já vistos valem só para itens sem promoção, têm limite de valor, 1 uso por CPF e validade curta.
- **Catálogo:** não há massa de pizza grande (só Massa Leve brotinho/frigideira, individuais). Alternativa: pizza congelada pronta, ou farinha de trigo + fermento biológico seco (sachê de 10 g por massa). Fardos de cerveja de lata 269 ml não existem; compre as latas avulsas.
