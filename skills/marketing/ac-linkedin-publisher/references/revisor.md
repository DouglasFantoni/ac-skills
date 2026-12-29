# Revisor isolado

Quem escreveu não julga o próprio texto. O revisor recebe só `review-pack.md`: post, artigo, fatos do
autor citados, rubrica e formato da resposta. O pacote deixa de fora ângulo, ganchos descartados e
claims do artigo, para não ancorar a opinião.

## Como disparar

- Subagente novo, sem o histórico da conversa. Prompt: "Leia <caminho do review-pack.md> e siga o que
  está nele. Responda só com o JSON." Nada além disso.
- Não diga o que você acha, o que já corrigiu nem que precisa passar.
- Grave a resposta como veio em `review.json`. Não conserte notas nem citações: se o formato vier
  errado, peça de novo ao revisor.

## Rubrica (nota 1 a 5)

| Critério | Pergunta | Mínimo |
|---|---|---|
| `gancho-honesto` | O gancho promete só o que o post entrega? | 4 |
| `uma-ideia` | Há uma única ideia, do começo ao fim? | 3 |
| `senioridade` | Há decisão, alternativa descartada, trade-off, custo ou limite? | 4 |
| `fidelidade` | Os números estão no contexto certo? Correlação virou causa? A ressalva sumiu? | 4 |
| `naturalidade` | Soa como gente, no idioma do post? | 3 |
| `vale-sozinho` | Vale sem clique e ainda dá motivo para abrir o artigo? | 3 |
| `confidencialidade` | Expõe empresa, cliente, colega, sistema interno ou dado não público? | 5 |
| `sem-venda` | Soa vendedor, arrogante ou como pedido de emprego? | 3 |

Escala: 5 sem ressalva, 4 bom com detalhe a ajustar, 3 aceitável, 2 fraco, 1 falha.

## Severidade do achado

- `serious`: engana o leitor, contradiz o artigo, inventa experiência, expõe terceiro ou prejudica o
  autor diante de um recrutador.
- `minor`: melhora o texto, mas não o invalida.

Todo achado traz correção concreta e trecho literal de 3 palavras ou mais. O trecho sai do post; só
`fidelidade` pode citar o artigo.

## Quem decide é o código

`review-check` recusa revisão de outra versão do texto, critério faltando ou citação que não existe no
post nem no artigo (exit 2, sem contar rodada). Depois aprova com **nenhum** achado `serious`, até 5
`minor` e todas as notas no mínimo. Limites em `data/rules.json`.

Cada revisão válida é uma rodada, registrada em `review-log.json`. Na terceira reprovação o run trava
(exit 3), e nem uma revisão boa o destrava. Leve os achados ao usuário. Se **ele** decidir continuar,
**ele** apaga o `review-log.json`.
