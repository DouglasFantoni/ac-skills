---
name: ac-carteira-investidor10
description: Gerencia as carteiras do usuário no Investidor 10 (posições, proventos, lançamentos de compra e venda, alertas por teto do modelo e relatório semanal). Use para carteira, rentabilidade, alertas de venda, expectativa da carteira ou para registrar, editar e apagar compra ou venda.
metadata:
  category: finance
  visibility: private
  version: 0.1.0
---

> **Fonte da verdade:** esta skill vive no repositório `ac-skills` (`skills/finance/ac-carteira-investidor10`). Altere lá, commite e rode `acs update`; não edite a cópia instalada.

# Carteira Investidor 10 ({{AC_USER_NAME}})

Lê e altera as carteiras no Investidor 10 por chamadas de API com a sessão do usuário. **Nunca é recomendação individual de investimento:** alertas são para {{AC_USER_NAME}} decidir, não ordens. Todo relatório termina dizendo isso.

## Onde estão as coisas

- Repositório privado `{{AC_INVEST_REPO}}`; clone local em `{{AC_I10_DIR_LOCAL}}`.
  - `i10.py` (cliente da API), `analise.py` (relatório e alertas), `dados/tetos.json` (teto e justo do modelo), `ledger/AAAA-MM.csv` (carteiras recomendadas do mês).
- Sessão: `$I10_SESSION` (padrão `~/.config/i10/session.json`, `chmod 600`), formato `{"cookies": {...}}`.
- Cópia da sessão na nuvem: `i10-session.json` no Drive (id `{{AC_I10_SESSAO_DRIVE_ID}}`), sem compartilhamento.
- **Cookie e CSRF nunca vão para o repositório, chat, log ou relatório.**

## Rodar na nuvem

1. Anexar o repositório (`add_repo`: `push`, porque o relatório atualiza `dados/tetos.json`), clonar e `register_repo_root`.
2. Ler o arquivo do Drive e gravar no caminho da sessão com permissão 600, sem imprimir.
3. `python3 i10.py check` a partir da raiz do clone. Saída 3 ou `logado: false`: sessão expirada, avisar e encerrar.
4. `python3 analise.py relatorio` e `python3 analise.py alertas` (saída 10 = há alertas).

Rodar **sem `python3 -I`**: quebra o import local de `i10`.

## Comandos do i10.py

- Leitura: `check`, `carteiras`, `posicoes [WALLET]`, `lancamentos WALLET [CAT]` (categoria: `Ticker`, `Fii`, `Etf`), `proventos [WALLET]`.
- Escrita: `add|edit WALLET [ID] --tipo BUY|SELL (--ticker CODE | --ticker-id N) [--ticker-type Ticker|Fii|Etf] --data dd/mm/aaaa --qtd Q --preco P [--custo C] [--yes]` e `rm WALLET ID [--yes]`.
- `--ticker CODE` resolve o id interno sozinho (ações, FIIs, ETFs, BDRs).
- `carteiras` pode devolver só os ids: conferir o nome na tela antes de agir sobre uma carteira (há risco de nomes repetidos).

## Escrita (compra, venda, edição, exclusão)

1. Rodar sem `--yes` (dry-run) e mostrar o resultado.
2. Confirmar com o usuário ativo, quantidade, preço, data e carteira.
3. Só então `--yes`. Depois, listar os lançamentos para conferir; a carteira leva até 5 minutos para recalcular.

Registrar no Investidor 10 não executa ordem na corretora, mas altera o histórico.

**Excluir carteira inteira:** o `i10.py` não faz; só pela tela do site. É permanente e apaga o histórico: antes, listar o que há nela (posições e proventos) e pedir confirmação explícita, mesmo que pareça duplicada ou abandonada.

## Valor das posições

Usar `equity_total` (quantidade × preço atual), **nunca `equity_brl`**, que já inflou o consolidado (07/12/2026). Conferir que a soma das classes bate com o total. Se o `analise.py` do clone não tiver `valor_posicao`, a correção ainda não está na `main`: avisar e usar o branch `correcao-valor-e-tabelas`.

## Formato do relatório (tabelas separadas)

1. **Por classe** (Ações, FIIs, ETFs, Total): valor de compra, valor atual, ganho/perda em R$ e %, peso, proventos.
2. **Por ativo**, uma tabela por classe: quantidade, preço médio, preço, valor de compra, valor atual, ganho/perda em R$ e %, proventos.
3. **Por que está caindo:** todo ativo com ganho/perda negativo, com ativo, %, motivo e data da fonte. Pesquisar na web a cada rodada (não reaproveitar motivo antigo), com link, separando fato noticiado de interpretação. Sem causa encontrada: "sem causa específica identificada". Perda menor que 2% é oscilação, sem pesquisa.
4. **Alertas, proventos por ano** (meses futuros são provisionados, não recebidos) **e ativos sem teto.**

Compra = quantidade × preço médio. Ganho/perda é só preço; proventos em coluna própria. O consolidado soma **todas** as carteiras (inclusive as de outros titulares, se houver), o que muda o peso de cada ativo: dizer isso e separar por carteira se pedido. Tabelas primeiro, uma linha de leitura por seção, sem repetir número.

## Expectativa para 12 meses (em todo relatório)

Doc vivo: {{AC_I10_DOC_EXPECTATIVA}}. Atualizar o mesmo doc, não criar outro.

- Seções: resumo, carteira hoje, cenário econômico (Focus: IPCA, PIB, Selic, câmbio; Copom; fiscal), expectativa por categoria e ativo (a favor / contra), cenários adverso/base/favorável, o que acompanhar, limites e fontes.
- Pesquisar a cada rodada, datar as fontes e abrir a página antes de citar número.
- Percentuais dos cenários são premissas, não previsão: dizer isso. Sem probabilidades inventadas, sem preço-alvo de casas, sem recomendar compra ou venda.
- Comparar o cenário base com Selic/CDI (bruto, antes de imposto).
- Na conversa: 3 a 5 linhas (leitura geral, o que mudou desde a semana anterior, link).

## Tarefa agendada

"Relatório semanal da carteira (Investidor 10)": semanal, na nuvem, **somente leitura na carteira** (nunca `add`/`edit`/`rm`), terminando com o aviso de não recomendação.

A cada rodada, antes dos alertas, recalcular com o modelo abaixo o teto e o justo dos ativos em carteira, gravar em `dados/tetos.json` com a data e subir no repositório privado (só esse arquivo). Ativo que não der para recalcular mantém o valor anterior e a data antiga, e o relatório diz qual foi.

Pedido que mude formato ou conteúdo do relatório vale para a skill **e** para o prompt da tarefa: atualizar os dois juntos.

## Alertas (analise.py)

- Ganho de +25% ou mais sobre o preço médio; perda de -25% ou pior.
- Peso acima de 25% da carteira consolidada.
- Preço acima do justo ou do teto do modelo.
- Tese marcada como "Revisão crítica".

## Modelo de teto (skills-b3 e `ac-validador-recomendacoes-b3`)

- Ações: teto = justo × 0,8 (Ke 10% real, margem de 20%).
- FIIs: só teto (`fii.py`). Fundos de papel e de fundos sem relatório gerencial lido ficam provisórios e conservadores.
- ETF: sem modelo; entra só nos alertas de peso e preço médio.
- Ao validar um ativo e em cada relatório semanal, gravar `teto`, `justo` e `data` em `dados/tetos.json` e subir no repositório.
- Scripts que consultam a CVM rodam em sequência, nunca em paralelo. Preço-alvo de casas nunca entra no modelo.

## Cruzamento com o consenso

Comparar os ativos da carteira com `ledger/AAAA-MM.csv`: quais saíram das carteiras recomendadas e quais seguem em várias casas. Consenso mede popularidade, não qualidade. Ainda não automatizado.

## API (referência)

- Sessão Laravel; `laravel_session` é HttpOnly, com validade deslizante de cerca de 30 dias (cada uso renova; cookies rotacionados são regravados localmente).
- Headers: `Referer` (sem ele: "Acesso não autorizado"), `X-Requested-With: XMLHttpRequest`, `Accept: application/json`. Escrita: `X-CSRF-TOKEN` (meta `csrf-token` de `/carteiras/resumo/`), `locale: pt`, `Origin`.
- Criar: `POST /api/minhas-carteiras/lancamentos/{carteira}/`. Editar: `POST .../lancamentos/{carteira}/transacao/update/`. Excluir: `DELETE .../lancamentos/{carteira}/0/{id}`.

## Sessão: manter e renovar

- Não precisa regravar o Drive a cada uso. Usar ao menos uma vez por mês.
- Para trocar o arquivo no Drive: o conector não edita o conteúdo; criar um arquivo novo, atualizar o id configurado (`acs vars set`), conferir que o novo funciona (`i10.py check`) e só então mandar o antigo para a lixeira, com confirmação.
- Expirou: abrir um Chrome dedicado com `--user-data-dir=%LOCALAPPDATA%\i10-profile --remote-debugging-port=9222`; o usuário faz o login (a senha nunca passa pelo agente); ler os cookies por CDP (`Storage.getCookies`, domínio do Investidor 10), gravar a sessão, atualizar o Drive e **fechar o Chrome** (o Windows repassa a porta 9222 em todas as interfaces).
- Não ler o banco de cookies do Chrome nem contornar o bloqueio de dados de cookie da ferramenta do navegador.

## Ambiente Windows + WSL

PowerShell estraga aspas aninhadas: gravar o `.sh` em `\\wsl.localhost\Ubuntu\tmp\` com LF e rodar `wsl -e bash /tmp/x.sh`. Nunca deixar token do GitHub em arquivo.

## Fora de escopo

Imposto de renda (só quando pedido) e conferência com a B3.

## Ideias ainda não implementadas

Retorno real vs IPCA/CDI/IDIV, armadilha de dividendo nos ativos em carteira, agenda de proventos vs DY projetado.
