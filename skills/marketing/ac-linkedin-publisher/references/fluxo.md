# Fluxo, arquivos e decisões de desenho

## Estado

```
~/.ac-linkedin/            (ou $AC_LINKEDIN_HOME)
  config.json
  ledger.jsonl             só acrescenta: prepared, published, metrics
  runs/<slug>--<idioma>/
    source.json  brief.md  draft.json  lint.json
    review-pack.md  review.json  review-log.json  approval.json
    package/
```

`AC_LINKEDIN_HOME` é lida direto do ambiente. Não está em `acs.json` porque o `acs` reserva o prefixo
`AC_` a placeholders e recusa declará-lo em `env`.

## config.json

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

Em `factsFiles` JSON, objeto com `metricProvenance` (lista de `{metric, status}` ou mapa
`métrica: status`) perde os textos que citam métrica com status diferente de `confirmed`. Se a métrica
não for localizada nos textos, o objeto inteiro é descartado.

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
- O `text` de um claim `author` precisa ser a frase do post, ou parte dela que contenha o verbo da
  experiência.

## Regras

Tudo em `data/rules.json`, com severidade, evidência (O oficial, E estudo, C consenso ou gosto, D
decisão de desenho) e fonte. As marcadas `design` são escolhas desta skill, sem estudo por trás; limiares
devem ser revistos depois de 10 ou mais posts próprios:

- **Número sem origem**: valor e tipo de unidade precisam existir no artigo. Número de `factsFile` só
  vale dentro de uma citação usada como prova, não por estar no arquivo.
- **Cópia do blog**: 12 palavras seguidas iguais, fora de aspas.
- **Duplicata**: mesmo artigo e idioma já publicados, com ângulo ou texto parecidos (60% das palavras ou
  sequências). Trocar uma palavra não escapa.
- **Cadência**: só avisa, porque preparar antes não faz mal. O checklist diz a partir de quando postar.
- **Hash**: cobre post, comentário, texto alternativo e a versão do artigo. Se o artigo mudar, refaça a
  partir do `extract`.
- `approve` e `package` rodam os gates de novo; `lint.json` é só registro.

## Link no corpo ou no comentário

O padrão é uma URL no fim do corpo, com imagem própria, porque o objetivo é tráfego. Os estudos
disponíveis medem impressões e divergem (C3 e C4 em `algoritmo.md`). Para saber no seu caso, varie
`linkPlacement` e compare **sessões no blog** por `utm_content`. O `report` só conclui com 10 posts
medidos, 5 por variante e 15% de diferença, e ainda assim é correlação.

## Segurança

- Rede: https, hosts da lista, timeout de 15 s, teto de 3 MB por página e 8 MB por imagem.
- O HTML é lido como dado: nada é executado e não há shell nem `eval`.
- Página sem JSON-LD de artigo, com canonical divergente, `noindex` ou sem data de publicação é
  recusada.
- Termo vetado sai mascarado nas mensagens.
