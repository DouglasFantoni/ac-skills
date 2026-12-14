---
name: "ac-validador-recomendacoes-b3"
description: "Consolida carteiras recomendadas de dividendos da B3, mede o acerto de cada casa com dados próprios e valida cada ativo com CVM e skills-b3 antes de entrar numa shortlist. Use para carteiras recomendadas do mês, boas pagadoras de dividendos para longo prazo, comparar casas de análise ou conferir se uma recomendação se sustenta."
metadata:
  category: finance
  visibility: private
  version: 0.1.0
---

> **Fonte da verdade:** esta skill vive no repositório `ac-skills` (`skills/finance/ac-validador-recomendacoes-b3/`). Nunca edite a cópia instalada no agente: altere no repo, commite e rode `acs update`.

# Validador de recomendações (B3, dividendos, longo prazo)

Objetivo: pegar o que o mercado recomenda, medir quem realmente acerta e testar cada ativo com dados primários. O resultado é uma shortlist com status, nunca uma ordem de compra.

## Princípios
- Rentabilidade divulgada pela própria casa é auto-declarada: serve como pista, nunca como peso. O peso vem do placar que nós calculamos.
- Consenso mede popularidade, não qualidade. As casas se copiam, então várias recomendações do mesmo ativo contam menos que parecem.
- A validação usa só dados primários (CVM, IBGE, RI) e a skill `analise-de-acoes-b3`. Preço-alvo de casa nunca entra no cálculo do modelo. Os dois mundos só se encontram na comparação final.
- Não ajustar parâmetros do modelo para concordar com o consenso. Divergência vira explicação no relatório (ROE do ciclo, método, horizonte), não exceção.
- Não é recomendação individual de investimento. Dizer isso no fim de todo relatório.

## Dependências (fora deste repo)
- **skills-b3** (`github.com/abnerk1/skills-b3`, projeto de comunidade): `analise-de-acoes-b3` (orquestradora), `acoes-financeiras`, `acoes-fluxo-normalizado`, `acoes-seguradoras`, `acoes-crescimento`, `acoes-ativos` e `analise-de-fiis`. Instalar copiando as pastas de `skills/` para `~/.claude/skills/`, sem sobrescrever skill existente. Ler o código antes de instalar ou atualizar. Usa só a biblioteca padrão do Python 3.
  - Premissas do modelo: dados CVM e IBGE, Ke de 10% real, margem de segurança de 20% (teto = justo × 0,8), sem preço-alvo de analistas.
- **Claude in Chrome** para o Status Invest (não abre por WebFetch).
- Não usar integração que peça CPF e senha da Área do Investidor.

## Dados do usuário
- Pasta de trabalho: `{{AC_INVEST_DIR}}`, com `ledger/AAAA-MM.csv` e `relatorios/AAAA-MM.md`.
- Cópia versionada (para rodar em sessão na nuvem): repositório **privado** `{{AC_INVEST_REPO}}`. Conferir que é privado antes de subir. Nunca commitar cookie, token ou sessão. Autenticação pela integração GitHub da sessão ou `gh` já logado; nunca escrever token em comando, script ou arquivo.

## Passos
1. **Coletar o mês.** Cobrir todas as casas que encontrar: BB, BTG, XP, Itaú BBA, Genial, Safra, Empiricus, Santander, Daycoval, Mirae, Ágora, Inter, Andbank, Terra, Ativa e as que o usuário pedir. Compilados (InfoMoney, Money Times, ADVFN, Investidor10 notícias) ajudam a achar as carteiras, mas a fonte primária é a página da casa.
   - Sem composição do mês: linha `n/d` com o motivo em `obs`, nunca preencher com mês anterior.
   - Só vale carteira **de dividendos**. Carteira geral (ex.: um Top 10 Ações) não substitui.
   - Peso não publicado e deduzido (ex.: pesos iguais): `confianca=media` e explicar em `obs`.
   - Dado vindo só de trecho de busca, com página que não abriu: `confianca=baixa`, "conferir na fonte da casa".
2. **Gravar no ledger.** Uma linha por casa, ativo e mês em `ledger/AAAA-MM.csv`, com as colunas:
   `casa,data_publicacao,ticker,peso_pct,dy_projetado_pct,dy_ano,confianca,fonte,obs`
   O ledger é a base do placar e **nunca se reescreve**: se o arquivo do mês já existe, parar e avisar. Meses antigos podem ser reconstruídos a partir das publicações mensais, com a URL de cada uma. Gerar por script (`csv.DictWriter`), não à mão.
3. **Placar de acerto (medido por nós).** Para cada casa, retorno total mensal da carteira (preço + proventos, pesos do ledger) contra IDIV e Ibovespa. Reportar: acumulado 12 meses, % dos meses acima do IDIV, pior queda e giro (trocas por mês). Preços e proventos vêm de brapi (se conectado), Status Invest pelo Chrome ou CVM. Com menos de 12 meses de ledger, usar peso igual e avisar (com um único mês, escrever "placar ainda não calculado"). Comparar com o número que a casa divulga e registrar a diferença.
4. **Consenso ponderado.** Score do ativo = soma do peso de acerto das casas que o recomendam. Mostrar ao lado o número bruto de casas.
5. **Validar com dados próprios** os ativos do topo do score (padrão: 10).
   - Cotação e liquidez não vêm dos scripts: buscar no Status Invest e registrar fonte e data. Com `javascript_tool`, ler `document.body.innerText` e extrair `VALOR ATUAL` e `LIQUIDEZ MÉDIA DIÁRIA`.
   - `cd ~/.claude/skills/analise-de-acoes-b3 && python3 classificar.py --ticker X --preco P --liquidez L`, depois a microskill indicada com `--empresa "NOME" --preco P` (FII: `analise-de-fiis/fii.py --ticker X`).
   - **Sempre em sequência, nunca em paralelo**: downloads simultâneos corrompem o zip da CVM em `~/.cache/cvm`.
   - Acrescentar: payout médio CVM, armadilha de dividendo (proventos acima do lucro em 3 anos, ou caixa que não os cobre), DY do modelo contra o DY projetado das casas e preço contra teto.
   - Faixas de apoio: DY de 6% a 13% é razoável; acima de 13% investigar (provento extraordinário ou preço caído); payout acima de 100% é insustentável.
   - **Conferir distorção antes de concluir:** justo muito abaixo do preço ou DY do modelo muito menor que o de mercado costuma ser quantidade de ações, units, grupamento ou ROE de ciclo curto (já visto em VIVT3, TIMS3, CPLE3 e AXIA3). Conferir no RI e rodar de novo com `--acoes` e `--pl-atual`; até lá, marcar "a conferir" e não concluir.
   - ROE muito alto extrapolado em perpetuidade é ponto frágil: dizer isso e o quanto muda o justo.
6. **Classificar** cada ativo:
   - Consenso e modelo confirmam (preço ≤ teto, tese Consolidada).
   - Consenso, modelo discorda (explicar a diferença).
   - Modelo aprova, fora do consenso ou com ressalvas (conferir liquidez e dados antes de destacar).
   - A conferir (provável distorção de dado).
   - Evitar (armadilha de dividendo, tese em revisão crítica ou liquidez baixa).
   Se nenhum ativo cair em um grupo, escrever "nenhum" em vez de afrouxar o critério.
7. **Relatório.** Fontes e datas no topo; quadro (ativo, casas, score, preço, justo, teto, viés, status da tese, DY modelo vs DY casas); grupos; placar das casas; "O que mudaria a conclusão" com o insumo que mais move o número; limitações (casas `n/d`, DY de quais casas entrou); aviso de não-recomendação.
8. **Salvar** ledger, relatório e placar em `{{AC_INVEST_DIR}}` e sincronizar com o repositório privado. Para cada ativo validado, gravar `teto`, `justo` e `data` em `dados/tetos.json` (é de onde os alertas de `ac-carteira-investidor10` leem).

## Regras de dados
- Cotação e liquidez: uma fonte por rodada, com data.
- Tributação de dividendos e JCP: conferir a regra vigente antes de comparar DY; dizer a data da checagem.
- Se um número vier de um script, citar o script. Não refazer conta à mão.
- Se fonte, ledger ou script falhar, entregar o que existe com o aviso do que faltou.

## Ambiente
- **Windows + WSL** (skills no WSL): aspas aninhadas quebram no PowerShell. Gravar o script com fim de linha LF em `\\wsl.localhost\<distro>\tmp\` e rodar `wsl -e bash /tmp/script.sh` (ou `wsl -e python3 -I /tmp/script.py`).
- **Nuvem:** usar o repositório privado. Se o shell não alcançar a CVM ou o Status Invest, rodar essa etapa no WSL ou avisar que ficou faltando.
