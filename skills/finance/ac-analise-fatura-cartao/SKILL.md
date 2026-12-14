---
name: "ac-analise-fatura-cartao"
description: "Analisa faturas de cartão de crédito (bancos com suporte: Bradesco; também aceita texto bruto de PDF): categoriza gastos, foca em comida (delivery, mercado, restaurantes), padrão por dia da semana, assinaturas, parcelas, plano de corte e dashboard HTML. Use quando colarem ou anexarem uma fatura ou pedirem como reduzir gastos do cartão."
metadata:
  category: finance
  visibility: private
  version: 0.1.0
---

> **Fonte da verdade:** esta skill vive no repositório `ac-skills` (`skills/finance/ac-analise-fatura-cartao/`). Nunca edite a cópia instalada no agente: altere no repo, commite e rode `acs update`.

# Análise de fatura de cartão

Use quando o usuário colar o texto de uma fatura (ou anexar PDF/CSV) e pedir análise, dashboard ou "como reduzir os gastos". Escopo: fatura de cartão. Para extrato de conta e dashboard familiar acumulado, use o plugin `n4flow-finance`, se instalado.

## 1. Parse

- Extraia da seção "Lançamentos": data (DD/MM), descrição, cidade e valor em R$. Guarde também total, vencimento e limite disponível.
- Agrupe por titular e cartão (cabeçalhos "NOME Cartão XXXX"), com o final do cartão no rótulo. Não presuma quantos cartões existem: cartões adicionais ou novos aparecem de um mês para outro.
- Una lançamentos quebrados em duas linhas (cidade na linha seguinte).
- Ignore o pagamento da fatura anterior ("PAGTO. POR DEB EM C/C"). IOF fica separado (categoria IOF).
- **Estornos** entram com valor negativo. Case cada um com a compra original e reporte o líquido; não conte compra estornada como gasto.
- **Parcelas**: sufixo `XX/YY`, às vezes colado ao nome (ex.: `LOJA DE01/02`). Detecte pelo sufixo, nunca pelo mês da data. Mantêm a data da compra original.
- Ano: mês posterior ao do vencimento pertence ao ano anterior.
- **Valide** antes de analisar: a soma por titular bate com "Total para <NOME>" e a soma geral com "Total da fatura". Se não bater, corrija o parse.

## 2. Categorias (primeira regra que casar)

Regras do usuário (têm prioridade): {{AC_FATURA_ESTABELECIMENTOS}}

| Categoria | Trechos |
|---|---|
| IOF | iof |
| Supermercado | supermercado, mercantil, mercearia, atacadão, assaí, atacadista, hortifruti, carnes; inclui mercado pedido por app (`IFD*... SUPERMERCADO`) |
| iFood/Delivery | `IFD*`, ifood, delivery |
| Alimentação/Restaurante | restaurante, padaria, confeitaria, pizza, pastel, gelato, sorvete, café, bar, lanches |
| Farmácia/Saúde | drogaria, farmácia, rdsaude, clínica, laboratório, vacinas |
| Pet | pet, vet, cobasi |
| Assinaturas | netflix, spotify, prime, hbo, viki, apple tv, chatgpt, claude, cursor, aws, wellhub, livelo, melimais, kotas |
| Telecom | vivo, claro, tim |
| Combustível/Transporte | auto posto, veloe, parking, estacionamento |
| Viagem | hotel, airbnb, decolar |
| Vestuário | marisa, renner, c&a, pernambucanas |
| Compras | americanas, mercadolivre, shopee, aliexpress, amazon varejo, daiso |
| Outros | o resto |

- Parcela é uma marcação (flag), não substitui a categoria de conteúdo.
- Trechos curtos (`bar`, `pet`, `vet`, `tim`, `iof`, `vivo`) casam só como palavra inteira: senão `pet` pega posto Petrobras e `bar` pega barbearia.
- Teste as regras mais específicas antes das genéricas (ex.: `IFD*` de supermercado antes de delivery; "amazon prime" antes de "amazon").
- Agrupe o mesmo lojista por trás de intermediários (`MP*`, `DL*`, `PG*`, `ASAAS*`).
- **Ambíguos** (nome de pessoa física, marketplace que também vende mercado, sigla desconhecida): não force em comida. Liste com valor e peça confirmação, avisando que os números mudam. Ofereça guardar as respostas nas regras do usuário (`acs vars set`).

## 3. Cálculo

Sempre em código (Python), nunca de cabeça nem "aproximadamente" antes de calcular. Calcule total por categoria e por titular, % da fatura, nº de lançamentos, ticket médio, top 10 e soma das parcelas.

## 4. Comida (delivery + mercado + restaurante)

- Total combinado e % da fatura.
- **Delivery**: nº de pedidos, ticket médio, pedidos/semana por titular, pedidos abaixo de R$ 30 e soma, lojas recorrentes.
- **Mercado**: nº de idas, compras grandes vs. idas picadas (abaixo de R$ 100), lojas que se repetem na mesma semana, mercado feito por app (taxa e preço maior).
- **Fora de casa**: separe saídas grandes (acima de R$ 150) dos gastos pequenos recorrentes (abaixo de R$ 60: padaria, gelato, café).

## 5. Dia da semana

Base: comida **e** total geral, sem parcelas, assinaturas, IOF, telecom e pares compra/estorno.

- Por dia: soma, nº de lançamentos, ticket médio e perfil dominante.
- **Normalize pelo nº de ocorrências de cada dia no período** e reporte a média por dia-calendário.
- Compare por categoria e titular; fim de semana vs. dia útil; fase do mês (1-10, 11-20, 21-31).
- Confira feriados e vésperas antes de atribuir um pico ao dia da semana.
- Procure relações concretas (delivery sobe após compra grande? mercado em dia útil e restaurante no fim de semana?).
- Uma fatura dá só 4 ou 5 ocorrências de cada dia: diga quando o padrão é fraco e sugira acumular faturas.

## 6. Fora da comida e comparação

- **Sangria**: juros, multa, rotativo, encargos. Se houver, é o primeiro item.
- **Saltos** em conta recorrente (ex.: telecom várias vezes acima do mês anterior): sugira conferir ou contestar.
- **Assinaturas**: mesmo serviço cobrado duas vezes (canais diferentes) e ferramentas que se sobrepõem. Ferramenta de trabalho de quem é PJ: pergunte se deve ir para a empresa.
- **Parcelas**: quanto já está comprometido nas próximas faturas e o que termina em breve.
- Cobranças muito próximas no mesmo lojista: peça para conferir duplicidade.
- Com fatura anterior disponível, compare. Queda forte pode ser gasto que migrou para outro cartão: diga isso em vez de afirmar economia. Não compare valor estimado com valor calculado sem avisar.
- O período da fatura segue o ciclo do cartão, não o mês civil. Não some compras soltas do fim do mês a uma fatura (entram na seguinte).

## 7. Entregáveis

- No chat: resumo curto com números, achados, 3-5 ações priorizadas por impacto em R$/mês (mostre a conta) e a lista de ambíguos. Ordene também por esforço: duplicidades e contestações, depois sobreposições, por último mudança de hábito.
- Dashboard (quando pedido; senão ofereça): HTML único, tema escuro, Chart.js via CDN, dados embutidos, pt-BR/R$:
  - cabeçalho com total, vencimento, limite disponível e cards por cartão;
  - pizza por categoria (R$ e %), barras por titular e categoria, linha diária por titular;
  - dia da semana (média normalizada, empilhado por categoria de comida);
  - top 10 e tabela ordenável com filtros por titular, categoria e busca, com total dinâmico;
  - insights.
- A fatura tem endereço e dados pessoais: não copie endereço, linha digitável ou número do cartão para o HTML, e não compartilhe o arquivo publicamente.

## 8. Estilo

Técnico e direto, no idioma do usuário (PT-BR/EN). Mostre dados e alavancas, sem julgamento moral. Saídas pontuais de lazer são escolha de quem gasta: apresente o valor e o trade-off, não mande cortar.
