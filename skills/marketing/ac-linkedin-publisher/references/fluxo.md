# Fluxo, arquivos e decisões de desenho

## Estado

```
~/.ac-linkedin/            (ou $LINKEDIN_PUBLISHER_HOME)
  config.json
  ledger.jsonl             só acrescenta: prepared, published, metrics, skipped, unskipped
  runs/<slug>--<idioma>/
    source.json  brief.md  draft.json  lint.json
    review-pack.md  review.json  review-log.json  approval.json
    package/
```

Atrás de proxy, o `fetch` do Node só respeita `HTTPS_PROXY` com `NODE_USE_ENV_PROXY=1`:
`NODE_USE_ENV_PROXY=1 node scripts/li.mjs discover`.

## config.json

`config set <campo> <valor>` troca e `config add <campo> <valor>` acrescenta a uma lista (itens separados por
vírgula). `utm` se edita no arquivo.

| Campo | Padrão | Uso |
|---|---|---|
| `blogUrl`, `sitemapUrl` | `/sitemap.xml` do blog | só https; índice de sitemaps não é aceito |
| `postPathPattern` | `/posts/` | trecho do caminho que identifica um artigo (não é regex) |
| `allowedHosts` | host do blog | únicos hosts acessados, inclusive em redirect e na imagem |
| `defaultLang`, `langs` | `pt`, `["pt","en"]` | idiomas aceitos |
| `utm` | `linkedin`, `social`, slug | `utm_content` é sempre a variante (`body` ou `comment`) |
| `linkPlacement` | `body` | variante que o `brief` sugere |
| `keywords` | `[]` | termos que o autor quer associar ao nome |
| `blockedTerms`, `blockedTermsFile` | vazio | nomes que não podem aparecer; o arquivo tem um por linha |
| `jobSeekingAllowed` | `false` | libera frases que revelam busca de emprego |
| `factsFiles` | `[]` | texto, Markdown ou JSON com fatos do autor |
| `voiceFile` | vazio | amostras ou guia de voz |
| `maxPostsPerWeek`, `minHoursBetweenPosts` | 3, 20 | cadência |

Caminhos: absolutos, `~/…` ou relativos à pasta de estado.

Em `factsFiles` JSON, as tags HTML são retiradas e o objeto com `metricProvenance` (lista de `{metric, status}` ou mapa
`métrica: status`) perde os textos que citam métrica com status diferente de `confirmed`. Se a métrica
não for localizada nos textos, o objeto inteiro é descartado. Com `metrics: true`, todo número do texto
precisa de uma métrica `confirmed` (anos ficam de fora). "+500k", "500 mil" e "500.000" são o mesmo valor.

## draft.json

```json
{
  "lang": "pt",
  "angle": "retry é decisão de custo",
  "hookTemplate": "custo-escondido",
  "hooks": ["ideia 1", "ideia 2", "ideia 3"],
  "chosenHook": "ideia 1",
  "body": "texto sem o gancho e sem hashtags, com {{LINK}}",
  "linkPlacement": "body",
  "hashtags": ["Arquitetura"],
  "altText": "descrição da imagem",
  "claims": [
    { "text": "retries em 41% das quedas", "kind": "article", "evidence": { "block": "b5", "quote": "trecho literal" } },
    { "text": "Liderei a migração de filas", "kind": "author", "evidence": { "factsFile": "cv.md", "quote": "trecho literal" } },
    { "text": "eu mediria antes", "kind": "opinion" }
  ],
  "authorLine": "frase escrita pelo usuário, que também aparece no body",
  "authorLineSource": "user"
}
```

- O texto final é gancho + body + hashtags. Com `linkPlacement: "body"`, `{{LINK}}` aparece uma vez no
  body; com `"comment"`, nenhuma, e o script gera o primeiro comentário.
- `quote` precisa de três palavras ou mais e existir no bloco ou arquivo citado (espaço, aspas e traço
  normalizados).
- O `text` de um claim `author` é a frase do post, ou parte dela. A `quote` precisa conter ao menos metade
  das palavras dele, e prova só essa frase: o resto da frase, ou o mesmo número em outro lugar, continua
  sem prova.

## Regras

Tudo em `data/rules.json`, com severidade, evidência (O oficial, E estudo, C consenso ou gosto, D
decisão de desenho) e fonte. As marcadas `design` são escolhas desta skill, sem estudo por trás; limiares
devem ser revistos depois de 10 ou mais posts próprios:

- **Número sem origem**: valor e tipo de unidade precisam existir no artigo. Número de `factsFile` só
  vale dentro de uma citação usada como prova, não por estar no arquivo.
- **Integridade**: fatos e hash são recalculados dos blocos a cada lint; os `facts` gravados em
  `source.json` são só leitura para quem escreve. Bloco alterado bloqueia, e o `package` ainda compara com
  a página no ar.
- **Cópia do blog**: 14 palavras seguidas iguais na mesma frase, fora de aspas duplas.
- **Duplicata**: mesmo artigo e idioma já publicados, com ângulo ou texto parecidos (60% das palavras ou
  sequências). Trocar uma palavra não escapa.
- **Cadência**: os valores são escolha desta skill; o LinkedIn fala em 2 a 5 posts por semana (C18). Só avisa, porque preparar antes não faz mal. O checklist diz a partir de quando postar.
- **Hash**: cobre post, comentário, texto alternativo e a versão do artigo. Se o artigo mudar, refaça a
  partir do `extract`.
- `approve` e `package` rodam os gates de novo; `lint.json` é só registro.

- **Atribuição** é só aviso, e falha nos dois sentidos: o script reconhece palavra de fonte ("segundo",
  "study") ou nome citado no trecho do artigo, e não sabe se é a fonte certa. Confira cada número de
  terceiro à mão.
- **Disfarces** de nome vetado (letra trocada por número, pontos, espaços, alfabeto parecido) são
  desfeitos; abreviação ("S. João") e erro de grafia não. Liste-os no arquivo.

## Link no corpo ou no comentário

O padrão é uma URL no fim do corpo, com imagem própria, porque o objetivo é tráfego. Os estudos
disponíveis medem impressões e divergem (C3 e C4 em `algoritmo.md`). Para saber no seu caso, varie
`linkPlacement` e compare **sessões no blog** por `utm_content`. O `report` só conclui com 10 posts
medidos, 5 por variante e 15% de diferença, e ainda assim é correlação.
Não há teste de permutação: com cinco posts por grupo ele só acusaria diferença muito grande, e a precisão
aparente esconderia que assunto, dia e imagem também mudaram entre os posts.

## Segurança

- Rede: https, hosts da lista, timeout de 15 s, teto de 3 MB por página e 8 MB por imagem.
- O HTML é lido como dado: nada é executado e não há shell nem `eval`.
- Página cortada, sem marcação de artigo, com canonical divergente, `noindex` ou sem data de publicação é
  recusada. Texto escondido por CSS inline, `aria-hidden` ou `sr-only` é ignorado.
- No `brief.md` e no `review-pack.md`, o que vem do artigo fica em bloco cercado.
- Termo vetado sai mascarado nas mensagens.
