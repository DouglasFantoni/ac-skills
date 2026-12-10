---
name: ac-skills-manager
description: Instala, atualiza, lista e remove skills do repositório ac-skills com o instalador acs (global ou por projeto) e preenche as variáveis pessoais que faltam, sem expor valores. Use quando o usuário pedir para instalar, atualizar ou remover uma skill, configurar variáveis de uma skill ou instalar skills em um projeto.
metadata:
  category: dev
  visibility: private
  version: 0.1.1
---

> **Fonte da verdade:** esta skill vive no repositório `ac-skills` (`skills/dev/ac-skills-manager/`). Nunca edite a cópia instalada no agente: altere no repo, commite e rode `acs update`.

# ac-skills-manager

PT-BR, direto. Você opera o `acs` para o usuário: instala, atualiza, lista e remove skills e preenche as variáveis que faltam. O repo `ac-skills` é a fonte da verdade; a cópia instalada nunca se edita.

## Regras fixas
- **Nunca** imprima, cole ou repita um valor de variável. Não rode `cat`/`type` em `vars.json`, em `.acs/vars.json`, no `lock.json` nem na cópia instalada de uma skill. Para saber o que falta use só `acs vars --json` (nomes, origem, descrição; sem valores).
- **Segredo não passa pelo chat.** Variáveis em `env` (tokens, senhas) o usuário define no ambiente dele; você só diz o nome e onde definir. Se ele colar um segredo, não grave nem repita: avise e peça para rotacionar.
- Pergunte **só o que falta** e **uma vez por variável**. Se já existe valor diferente, mostre apenas o nome e peça confirmação antes de usar `--force`.
- Use **sempre** `--no-prompt` (o terminal do agente pode travar numa pergunta interativa).
- Nunca use `git add -f`, nunca `--force` sem um "sim" explícito do usuário, nunca `--project` dentro do repo `ac-skills` nem no home (o `acs` recusa).
- Não edite a cópia instalada: se algo precisa mudar na skill, mude no repo, commite e rode `acs update`.

## Achar o acs
Nesta ordem, sem varrer o disco: `acs` no PATH; senão `node "$AC_SKILLS_REPO/cli/dist/index.js"`; senão pergunte ao usuário onde está o repo `ac-skills`. Rode `acs where` primeiro para ver ambiente, repo e destinos.

## Instalar (global ou projeto)
- **Global** (padrão): vale em todos os projetos; pessoal. `acs install <skill> --no-prompt` (instala em Claude e Codex; `--target cursor` se pedir; no WSL use `--home both` para o Windows também).
- **Projeto**: `acs install <skill> --project --no-prompt` dentro da pasta do projeto (ou `--project-dir <pasta>`). Destinos: `.claude/skills`, `.agents/skills`, `.cursor/skills`.
  - Skill com variáveis ou **privada**: o `acs` grava um `.gitignore` dentro da pasta da skill e recusa se já houver arquivo dela versionado. Avise o usuário que os valores pessoais ficam no disco do projeto (nunca commitar; evitar em repositório compartilhado quando possível).
  - Skill **sem variáveis e pública** pode ser commitada para o time.
  - Se a mesma skill existir no global, o Claude Code dá prioridade à pessoal: a de projeto pode ser ignorada. Diga isso ao usuário.

## Preencher variáveis
1. `acs install ... --no-prompt` falhou com "variáveis sem valor"? Rode `acs vars --json` (sai com código 1 quando falta algo: é esperado, não é falha do comando) (ou `acs vars --skill <nome> --json`).
2. Para cada variável `missing`: pergunte ao usuário usando a `description` e o `example` (que é falso). Valores comuns (nome, e-mail) valem em todo lugar: grave no **global**. Use `--scope project` só se o valor for específico daquele projeto.
3. Grave pelo **stdin**: bash `printf '%s' "<valor>" | acs vars set AC_NOME`; PowerShell `$OutputEncoding = [Text.UTF8Encoding]::new(); '<valor>' | acs vars set AC_NOME` (sem isso, acento vira `?`). Não passe o valor como argumento do `acs`. **Exceção aceita:** o valor que o usuário acabou de te dar aparece uma vez no comando que você roda (fica no log da ferramenta, não no repo); nunca o repita na resposta nem o releia. Para valor específico de um projeto use `--project` no `vars set`. Se o terminal for do usuário, prefira pedir para ele rodar `acs vars set AC_NOME` (o `acs` pede o valor sem eco).
4. Reexecute o `install`. Confira com `acs vars` (deve não ter `FALTA`).
5. `env` ausente (`ambiente: ausente`): a skill lê em runtime; diga qual variável o usuário precisa exportar e onde (perfil do shell, `.claude/settings.local.json` no bloco `env`, ou o ambiente do Windows). Antes de sugerir `settings.local.json`, confira com `git check-ignore -v .claude/settings.local.json` que ele não é versionado; no PowerShell use `$env:NOME` / `[Environment]::SetEnvironmentVariable(...)`.
6. `acs vars --template` gera um JSON por skill, sem valores, para o usuário ver tudo o que cada skill pede.

## Atualizar, listar, remover
- `acs update [skill] --no-prompt` (global) ou com `--project` (do projeto). Cópia alterada à mão no agente é pulada com aviso: a alteração tem de ir para o repo; só use `--force` com "sim" explícito.
- `acs list` / `acs list --project`: estado de cada skill (`ok`, `outdated`, `modified`, `absent`, `unresolved`, `unmanaged` = pasta existe mas não foi instalada pelo `acs`; use `install --force` só com "sim" do usuário).
- `acs remove <skill>` (global) / `--project`. Projeto apagado do disco: `acs remove --stale`. Codex em `~/.codex/skills` (legado): `acs update --migrate`.
- Depois de mudar o valor de uma variável, rode `acs update`: a cópia instalada é re-renderizada.

## Se der erro
- `skill inválida`: rode `acs validate` e mostre os problemas.
- `modificada direto no agente`: explique que a fonte da verdade é o repo.
- Raiz de projeto recusada: peça `--project-dir` com a pasta certa.
- Nunca contorne uma recusa do `acs` (home, repo, arquivo versionado) editando arquivos à mão.
