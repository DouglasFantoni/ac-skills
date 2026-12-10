# Por que esta skill existe (decisões de design)

Pesquisa em 09/12/2026 (GitHub e skills.sh). As skills existentes se dividem em três grupos:

1. **Auditores** (ex.: `vxcozy/sanitize`): procuram e relatam PASS/WARN/FAIL, não corrigem.
2. **Redatores destrutivos** (ex.: `sanitize-project`, `opensource-pipeline`, `sanitize-git-repo`): apagam ou trocam por `[REDACTED]`/`.env.example` numa cópia. O valor se perde.
3. **Personalizadores** (ex.: `personalize-skills`): o repo traz `[YOUR_*]` e uma skill preenche **na cópia instalada**. Isso quebra "o repo é a fonte da verdade" (o próximo update sobrescreve ou gera drift).

Nenhuma troca por variável com os valores guardados fora do repo **e** renderizada na instalação. Esta skill faz isso:
- o repo guarda só `{{AC_*}}`;
- `vars.json` (fora do repo) guarda os valores;
- `acs install/update` renderiza as variáveis e calcula o hash sobre o conteúdo renderizado;
- segredos nunca são renderizados em arquivo.

Boas práticas aproveitadas de outros projetos: operar com backup/cópia (`sanitize-project`), relatório sem valores brutos e sidecar com o mapa (`agentward sanitize`), ignorar placeholders conhecidos (`your_`, `changeme`), parametrizar em vez de apagar (`opensource-pipeline`), lembrar que o histórico do git continua com o dado (`sanitize-git-repo`).

Matt Pocock (`mattpocock/skills`) resolve outro problema: configuração **por repositório**. Uma skill única (`/setup-matt-pocock-skills`) pergunta ao usuário e escreve docs em prosa (`docs/agents/*.md`, bloco "Agent skills" no AGENTS.md/CLAUDE.md) que as demais skills leem em runtime. Serve para preferências do projeto, não para dado pessoal ou segredo.

## v0.2.0: audit-first

Inspirado em `vxcozy/sanitize` (vários checks com PASS/WARN/FAIL), `sanitize-project` (sinaliza em vez de redigir em silêncio), `agentward` (o relatório nunca traz PII bruta), `sanitize-git-repo` (inventário → placeholders descritivos → verificar → lembrar do histórico) e `opensource-pipeline` (parametrizar):

- `audit` só relata; quem decide é o agente, achado a achado, por uma matriz (variável | env + rotação | generalizar | remover | ignorar | reescrever histórico). `apply --ids` aplica só o que vira variável; o resto é edição manual.
- Saída (texto e `--json`) só com valores mascarados; caminhos com dado pessoal também saem mascarados. Valores reais ficam no sidecar (600, pasta 700) e somem após `apply --write`; auditoria sem achados apaga o sidecar antigo.
- Histórico: um único `git log --all -p -U0` lido pelo próprio script, com os mesmos detectores. Nenhum valor vai em argv (nada de `git log -S <valor>`: vazaria em `ps` e um valor começando com `-` viraria opção).
- Variáveis conhecidas = `vars.json` + ambiente `AC_*` (só para procurar; o ambiente nunca é gravado em `vars.json`). Casam por palavra inteira e nunca dentro de um placeholder existente.
- Arquivo não UTF-8 (ex.: `.ps1` em ANSI ou UTF-16) não é lido nem reescrito: entra em `unscanned` para revisão manual, em vez de ser corrompido.
- Barras invertidas antes de placeholder contam em pares no render do `acs` (cada par vira uma barra; barra ímpar = literal). O `apply` dobra a sequência de barras antes da variável, então `C:` + `Users` + usuário (inclusive escapado em JS/JSON) volta idêntico na instalação.
- Detectores com custo linear em linhas longas (minificados, base64): lookbehind no início de e-mail e host.
