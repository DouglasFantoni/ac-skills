# Plano: variáveis declaradas, instalação por projeto e ac-skills-manager

> **Nota:** este plano é histórico. As seções 0 a 11 descrevem o desenho inicial; onde divergirem da seção 12 (precedência projeto > ambiente > global, `acs.json` em vez de `metadata.variables`, `.gitignore` dentro da skill em vez de `.git/info/exclude`), vale a seção 12 e o código.

Decisões já tomadas com o dono do repo (09/12/2026): repo é a fonte da verdade, instalação por cópia, valores pessoais fora do repo, segredos nunca renderizados; instalação por projeto com `--project`; variáveis declaradas em cada skill; valores globais em `~/.skills-manager/vars.json` e por projeto em `.acs/vars.json`; uma skill de gestão que instala e preenche o que falta; template JSON gerado.

## 0. Estado atual (base)
- `cli/src`: `frontmatter.ts` (parser mínimo; só `metadata:` com valores string), `skills.ts` (descoberta e `validate`), `render.ts` (`buildSkillFiles` troca `{{AC_*}}`), `vars.ts` (`mergedVars` = global + ambiente), `core.ts` (`installSkill`, `updateInstalled`, `removeInstalled`, `stateOf`), `lock.ts` (versão 1, chave = caminho de destino), `targets.ts` (diretórios globais), `index.ts` (comandos).
- Lockfile `~/.skills-manager/lock.json`; marcador `.acs-source.json` em cada cópia.

## 1. Declaração de variáveis no frontmatter
```yaml
metadata:
  category: dev
  visibility: private
  version: 0.2.0
  variables:
    AC_FULL_NAME:
      description: Nome completo usado nos formulários
      example: Maria Exemplo
      required: true        # padrão: true
  env:
    GITHUB_TOKEN:
      description: Token lido em runtime (nunca renderizado)
```
- `variables`: nomes `AC_*` renderizados como `{{AC_*}}`. `env`: variáveis de ambiente lidas em runtime pela skill (segredos); nunca vão para arquivo.
- **Parser**: generalizar `frontmatter.ts` para mapas aninhados por indentação (profundidade 3), mantendo a API atual (`FmValue` recursivo). Booleanos `true/false` viram string `"true"/"false"` (sem YAML completo).
- **validate** (`skills.ts`):
  - placeholder usado e não declarado: **erro**;
  - declarada (`variables`) e não usada: **aviso**;
  - nome fora do padrão `AC_[A-Z0-9_]+`, ou `AC_SECRET_*` em `variables`: **erro** (segredo vai em `env`);
  - `env` com nome inválido: **erro**; sem `description`: aviso.
  - exemplo (`example`) passa pelo mesmo scan de dados pessoais do repo: precisa ser falso.

## 2. Camadas de valores
Precedência: **ambiente > projeto (`.acs/vars.json`) > global (`~/.skills-manager/vars.json`)**.
- `vars.ts`: `resolveVars({ projectRoot? })` devolve `{ values, source }`, onde `source[nome] ∈ env|project|global`. Só nomes `AC_*` entram pelo ambiente (como hoje).
- Raiz do projeto: `--project-dir <caminho>` ou, por padrão, a raiz do repositório git que contém o diretório atual (`git rev-parse --show-toplevel`); sem git, o diretório atual.
- Instalação global usa só global + ambiente. Instalação por projeto usa as três camadas.
- `.acs/vars.json`: criado com permissão 600; junto vai `.acs/.gitignore` contendo `*` (a pasta se ignora sozinha, sem tocar no `.gitignore` do projeto).

## 3. Instalação por projeto (`--project`)
- Destinos (confirmar na documentação de cada ferramenta antes de fixar): Claude `<raiz>/.claude/skills`, Codex `<raiz>/.agents/skills`, Cursor `<raiz>/.cursor/skills`. Padrão de alvos continua `claude,codex`.
- `Home` ganha o tipo "project" (raiz = projeto); `targetDir(home, target, scope)`.
- Lockfile versão 2: entradas ganham `scope: "global" | "project"` e `projectRoot?`. Leitura aceita v1 (entradas viram `global`) e regrava como v2. Chave continua sendo o caminho absoluto de destino.
- `update`, `remove`, `list`, `where` agem no escopo escolhido: sem `--project`, global; com `--project`, só as instalações daquele projeto.
- **Skill com variáveis em projeto** (não bloqueia): avisa, adiciona os destinos a `.git/info/exclude` (via `git rev-parse --git-path info/exclude`; ignora se não houver git) e imprime o aviso de que `git add -f` ainda commitaria valores pessoais. **Skill sem variáveis**: nada de exclude (pode ser commitada).
- Windows/WSL: caminhos de projeto são os do ambiente atual; `--home both` não se aplica a `--project` (erro claro se combinado).

## 4. Comandos de variáveis
- `acs vars` (existe): lista usadas × definidas. Passa a mostrar a **origem** (env/project/global), as `env` declaradas (presente ou ausente no ambiente atual; nunca o valor) e a descrição.
- `acs vars --json`: mesmo conteúdo em JSON, sem valores (para o agente).
- `acs vars --template [--skill <nome>]`: JSON agrupado por skill, com descrição, exemplo e valor vazio. Nunca lê valores reais. É gerado, não mantido à mão.
- `acs vars set <AC_NOME> [--project] [--force]`: valor pelo **stdin**; se já existe com valor diferente, falha pedindo `--force`; `AC_SECRET_*` ou nome inválido: erro. Grava no arquivo da camada escolhida (global por padrão).
- `acs vars unset <AC_NOME> [--project]`.
- Segredos em argumento de linha de comando: **proibido** (só stdin).

## 5. Preenchimento no `install`/`update`
- Faltou variável obrigatória: se há TTY e não há `--no-prompt`, pergunta (valor visível para `variables`, que não são segredos; `example` como dica) e grava na camada escolhida (`--project` grava no projeto, senão global); depois continua.
- Sem TTY ou com `--no-prompt`: falha listando só os **nomes** que faltam e a dica `acs vars set` / skill `ac-skills-manager`.
- Implementação testável: interface `Prompter { ask(name, meta): Promise<string|undefined> }` injetada (readline na CLI real, fake nos testes).
- `env` declarada e ausente no ambiente: só **aviso** (a skill lê em runtime).

## 6. Skill `ac-skills-manager` (categoria dev)
Orienta o agente a: instalar, atualizar, listar e remover skills com o `acs`; ler o que falta com `acs vars --json`; perguntar ao usuário **só o que falta**; gravar com `acs vars set` pelo stdin; confirmar antes de sobrescrever; para segredos mandar o usuário definir a variável de ambiente (nunca receber no chat); explicar `--project` e o risco de commit; nunca imprimir valores; localizar o `acs` (`acs` no PATH, `AC_SKILLS_REPO`, ou `node <repo>/cli/dist/index.js`). Não declara variáveis.

## 7. Compatibilidade e segurança
- `acs` v1 de lock continua legível; sem mudança de hash (conteúdo renderizado igual).
- Nenhum valor impresso em stdout/stderr/JSON/mensagens de erro (testes verificam com valores falsos montados em runtime).
- Escrita de `vars.json` com permissão 600, diretório 700; rename atômico.
- `.git/info/exclude` só recebe os caminhos de destino exatos.
- Dados pessoais no `example` bloqueados pelo scan.

## 8. Testes
- frontmatter: mapas aninhados em 3 níveis; compatibilidade com o formato atual.
- validate: usado e não declarado (erro), declarado e não usado (aviso), `AC_SECRET_*` em `variables` (erro), `env` inválida.
- camadas: precedência env > projeto > global; `source` correto; `.acs/.gitignore` criado.
- `--project`: destinos, lockfile v2 com escopo, migração v1→v2, `list/remove/update` por escopo, exclude no git temporário, sem exclude quando não há variáveis, erro com `--home both`.
- `vars --json` e `--template` sem nenhum valor real; `vars set` (conflito sem `--force`, segredo recusado, stdin).
- prompt: fake preenche faltantes e grava na camada certa; sem TTY lista nomes.

## 9. Documentação
README (instalação global × projeto, variáveis, camadas), `docs/conventions.md` (seção Variáveis com `metadata.variables`/`env`), `AGENTS.md`, `docs/features/agents-and-rules.md` (referência cruzada) e esta página. Quando o computador reconectar, reconciliar com a doc do Douglas em `docs/features` sobre `--project`.

## 10. Ordem de implementação
1. Parser + `metadata.variables/env` + validate + testes.
2. Camadas (`resolveVars`) + `.acs/` + testes.
3. Lockfile v2 + `--project` (targets, core, index) + exclude + testes.
4. `vars --json`, `--template`, `set`, `unset` + testes.
5. Prompt interativo + testes.
6. Skill `ac-skills-manager` + declarar variáveis nas skills existentes (nenhuma usa hoje) + docs.
7. typecheck, build, testes, `validate`, scan, pacote para o WSL.

## 11. Riscos e perguntas em aberto
- Caminhos de skills por projeto no Codex e no Cursor: confirmar antes de fixar.
- Parser YAML próprio é mínimo: documentar o subconjunto aceito e falhar com mensagem clara.
- `git add -f` em pasta com valores renderizados: mitigado por aviso, exclude e pre-commit, não eliminado.
- Valores digitados no chat com o agente ficam no histórico da conversa (escolha do usuário); segredos nunca.

---

## 12. Decisões após a revisão do Opus e a pesquisa (09/12/2026) — o que mudou no plano

Implementado conforme abaixo (substitui o que o texto acima diz de diferente):
- **Declaração em `acs.json`** (JSON puro na raiz da skill), não no frontmatter YAML: evita estender o parser e o risco de `metadata` aninhado ser recusado por validadores da especificação de skills. Campo `required` removido: toda variável declarada é obrigatória.
- **Precedência: projeto > ambiente > global.** Do ambiente só entram nomes declarados por alguma skill; nunca `AC_SECRET_*` nem `AC_SKILLS_*`.
- **Valores resolvidos por entrada do lock** (`projectRoot` da entrada), não por um conjunto único de valores do processo: um `update` disparado de outro diretório não mistura projetos.
- **Guardas do `--project`:** raiz resolvida com `realpath`; recusa o home (nativo e do Windows), o repo ac-skills e qualquer pasta dentro dele; recusa combinar com `--home`; recusa instalar skill privada ou com variáveis quando já há arquivo versionado no destino.
- **Ignorar no git:** `.gitignore` com `*` **dentro da pasta da skill** (fora do hash) em vez de `.git/info/exclude`. Skill privada conta como "com dados pessoais". Marcador sem caminho absoluto em projeto.
- **Lockfile v2** (entradas com `scope` e `projectRoot`); leitura aceita v1 e grava backup `lock.v1.json`. Lock único global (a chave é o caminho absoluto); limitação: o mesmo projeto visto por WSL e Windows aparece com caminhos diferentes.
- **Erros de JSON** (`vars.json`, `lock.json`, `acs.json`) nunca citam trecho do conteúdo.
- **Prompt interativo** só com TTY em entrada e saída, sem `CI`, sem `--no-prompt` e sem `--dry-run`; grava no global por padrão (`--scope project` para sobrescrever). A skill do agente usa sempre `--no-prompt`.
- **`vars set`:** só stdin; tira BOM e uma quebra de linha final; recusa vazio, > 4096 caracteres e caractere inválido (encoding); conflito exige `--force` e a mensagem cita só o nome.
- **Codex:** o alvo passou de `~/.codex/skills` para `~/.agents/skills` (e `<projeto>/.agents/skills`), que é o local documentado pela OpenAI. Cursor lê `.agents/skills` e `.codex/skills` também.
- **Claude Code:** skill pessoal tem prioridade sobre a de projeto; o `install --project` avisa quando a mesma skill já está no global.
- Fora desta rodada: tornar o `audit` do remover ciente de `.acs/vars.json`; lock por projeto com caminhos relativos; `update --all-projects`; `acs vars --check` para CI.
