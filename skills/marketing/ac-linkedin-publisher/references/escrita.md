# Como escrever o post

Leitor: alguém técnico, ou quem contrata gente técnica, passando o feed no celular. O post precisa
valer sem o clique. O artigo é o aprofundamento, não o prêmio.

## Uma ideia

Escolha uma seção do artigo, não o artigo todo. Teste: complete "depois de ler, a pessoa vai ___
diferente". Se a frase precisar de "e", são dois posts. Se o artigo não rende uma ideia forte, diga isso
ao usuário em vez de inflar.

## Sinal de senioridade

Júnior descreve a ferramenta. Sênior mostra o critério. O post precisa de pelo menos dois destes:

- a decisão e o que ela custa;
- a alternativa que foi descartada, e por quê;
- o limite: quando isso não vale;
- o que os dados não provam;
- o que quebra se der errado, e para quem.

Não declare senioridade ("com minha vasta experiência"). Não peça vaga, não diga que está disponível e
não se elogie: o lint barra o pedido, e o resto o revisor pega.

## Estrutura que costuma funcionar

1. **Gancho** (`chosenHook`): uma frase completa, até 140 caracteres, que já entrega a posição. Abra pela
   dor de quem lê (a fila de revisão que não anda), não pela técnica (o recurso novo da ferramenta). Nada
   de referência solta: "isso", "como vimos" e "eles" não significam nada para quem chega pelo feed.
2. **Contexto**: o fato ou situação, com a fonte perto do número.
3. **Critério**: a decisão, a alternativa e o custo. Três a cinco itens curtos ajudam se forem
   paralelos; use `•`, não Markdown.
4. **Contraponto ou limite**: o melhor argumento contrário, tratado a sério.
5. **Frase do autor** (`authorLine`), quando houver.
6. **Link**: diga o que há no artigo que não está no post ("a tabela por tipo de caminho está aqui:
   `{{LINK}}`").

Alvo de 600 a 2.200 caracteres, parágrafos de uma a três frases. Pergunta final é opcional; se usar,
que seja específica e que mereça resposta.

## Ganchos

Escreva três, cada um sobre uma **ideia** diferente, não a mesma com outras palavras. Os modelos em
`data/hooks.json` dizem quando usar e como cada um costuma dar errado. O gancho não pode prometer mais
do que o post entrega.

## Números

- Use o valor do artigo. Arredondar 36,4% para 36% conta como número novo.
- Mantenha a unidade: porcentagem, pontos percentuais, moeda e contagem não se misturam.
- Diga de quem é o dado, no mesmo parágrafo ou no vizinho.
- Preserve a ressalva: correlação, amostra pequena, pesquisa de fornecedor.
- Vale também para número por extenso, texto alternativo e hashtag. "Metade", "a maioria" e "dobrou"
  geram aviso se o artigo não disser isso.
- Contagem da sua própria lista ("3 decisões") também é barrada em algarismo, porque o script não sabe
  distinguir. Escreva por extenso (até dez, só avisa) ou reformule.

## Primeira pessoa

Toda frase em primeira pessoa é barrada, menos as formas de opinião, de condicional e de referência ao
próprio artigo listadas em `allowedFirstPerson`, nos léxicos de `data/`.

| Tipo | Exemplo | Precisa de |
|---|---|---|
| Opinião | "acho que vale medir antes", "eu começaria por", "me parece" | nada, mas tem de ser defensável |
| Artigo | "no meu artigo", "resumi os estudos" | nada |
| Experiência | "liderei a migração" | claim `author` com citação literal de um `factsFile`, no idioma do post e sobre a mesma coisa |
| Frase do usuário | o que ele escreveu na conversa | `authorLine` (até duas frases) + `authorLineSource: "user"` |

Sem prova, reescreva em terceira pessoa ou no impessoal: "um time que…", "o custo aparece quando…".

## Linguagem

- Escreva no idioma do artigo como quem escreve direto nele. O post em inglês não é tradução do
  português.
- Aspas só para citação literal do artigo. Aspas de ênfase ou de fala imaginada são barradas.
- Verbo concreto, frase curta, termo técnico quando ele é o nome certo. `robusto`, `harness` ou
  `ecossistema` não são problema; três clichês no mesmo parágrafo são.
- Evite "não é X, é Y", tríades automáticas, frase de efeito solta em cada linha e travessão.
- Se houver `voiceFile`, imite o que ele mostra e respeite o que o autor nunca faz. Sem ele, não diga
  que o texto está na voz do usuário.
- Nada de promessa de texto "indetectável": o objetivo é ser bom e verdadeiro.

## Voz do autor

Para montar o `voiceFile`, peça de 3 a 5 textos que o usuário escreveu sozinho (posts, mensagens longas,
README), no idioma do post. Leia e escreva um arquivo curto com:

1. **Como ele abre e fecha** um texto, com um exemplo literal de cada.
2. **Ritmo**: tamanho médio de frase e de parágrafo, uso de lista.
3. **Palavras e construções que repete**, com exemplos.
4. **Como discorda e como admite dúvida**, com exemplo.
5. **O que nunca faz**: gíria, emoji, exclamação, pergunta no fim, superlativo. Ausência em amostra pequena
   é provisória: marque como "não vi" e confirme com ele.

Mostre o arquivo, corrija com ele, salve fora do repo e registre com `config set voiceFile <arquivo>`.
Quando o `brief` trouxer "O que o autor mudou nos últimos posts", trate como regra de voz mais recente.

## Imagem

O pacote leva a capa do artigo. O `altText` descreve o que se vê, no idioma do post. A legenda que vem
do blog pode estar em outro idioma: não copie sem ler.
