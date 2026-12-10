# Feature: além de skills (subagentes e rules)

Status: proposta, nada implementado. Hooks ficam **fora por enquanto** (ver o fim).

## Objetivo
O repo continua sendo a **fonte da verdade** e o `acs` continua instalando por **cópia**. Passa a cobrir mais dois tipos, com o mesmo fluxo (alterar no repo, commitar, `acs update`), o mesmo prefixo `ac-`, o mesmo versionamento e as mesmas regras de dados pessoais e variáveis:

- **Subagentes** (agents): um arquivo markdown com frontmatter (nome, descrição, ferramentas, modelo) e o prompt.
- **Rules**: instruções persistentes que o agente carrega sozinho (estilo, convenções, avisos de segurança).

## Onde fica no repo
Primeiro o tipo, depois a categoria, como já é com `skills/`:

```
skills/<categoria>/ac-<nome>/SKILL.md      (hoje)
agents/<categoria>/ac-<nome>.md            (novo; um arquivo por subagente)
rules/<categoria>/ac-<nome>.md             (novo; um arquivo por rule)
```

Categorias: as mesmas (dev, finance, home, ads, marketing, leisure). O nome do arquivo é o nome da peça e leva o prefixo `ac-`, como nas skills.

Frontmatter comum a todo tipo (campos próprios do agente/rule ficam no mesmo bloco, o resto vai sob `metadata:`):

```yaml
---
name: ac-revisor-de-pr
description: quando usar
metadata:
  category: dev
  visibility: private
  version: 0.1.0
---
> **Fonte da verdade:** esta peça vive no repositório `ac-skills`. Altere lá, commite e rode `acs update`.
```

A linha de fonte da verdade continua obrigatória e o `acs validate` passa a conferir os três tipos.

## Onde instala (por ferramenta)
Alvos padrão continuam sendo Claude e Codex; Cursor entra com `--target`. **Antes de implementar, confirmar na documentação atual de cada ferramenta**: os formatos abaixo mudam rápido e parte vem de memória.

| Tipo | Claude Code | Cursor | Codex |
|---|---|---|---|
| Subagente | `~/.claude/agents/<nome>.md` | `.cursor/agents/` (verificar suporte e formato) | verificar (formato próprio, possivelmente TOML) |
| Rule | `~/.claude/rules/<nome>.md` | `.cursor/rules/<nome>.mdc` (converter o frontmatter) | sem pasta de rules: bloco gerenciado dentro de `~/.codex/AGENTS.md` |

Nota (pesquisa de 09/12/2026): para **skills**, Codex usa `~/.agents/skills` e `<repo>/.agents/skills`; Cursor lê `.cursor/skills`, `.agents/skills`, `.claude/skills` e `.codex/skills`; Claude Code lê `~/.claude/skills` e `<projeto>/.claude/skills` e dá prioridade à pessoal. Subagentes e rules ainda não foram verificados.

Pontos que pedem decisão:
- **Cursor e rules de usuário:** as rules globais do Cursor ficam nas configurações e não em arquivo; só dá para instalar por projeto (`.cursor/rules`).
- **Codex e rules:** como não há pasta, o `acs` escreve um bloco delimitado por marcadores (`acs:begin ac-<nome>` / `acs:end`) no `AGENTS.md` e atualiza só o que está entre eles, preservando o resto do arquivo. Drift é medido sobre o bloco.
- **Formato por ferramenta:** o repo guarda um formato único (markdown com o frontmatter acima) e o `acs` converte na instalação (por exemplo `.md` para `.mdc`). Campos que uma ferramenta não suporta são descartados e listados no `--dry-run`.

## Mudanças no `acs`
- Descoberta: `discoverSkills` vira `discoverItems` com `type: skill | agent | rule`.
- Comandos aceitam o nome (`acs install ac-revisor-de-pr`); o tipo vem de onde a peça está. Nomes são únicos entre tipos. Filtro novo: `acs list --type agent`.
- Lockfile e marcador `.acs-source.json`: ganham o campo `type`. A chave continua sendo o caminho de destino.
- Cópia de arquivo único: reaproveita staging e rename atômico; para o bloco do Codex, escreve o arquivo inteiro com o bloco substituído, também por rename.
- Variáveis: o mesmo `{{AC_*}}` e `AC_SECRET_*`, com a mesma renderização e hash sobre o conteúdo renderizado. Em pasta de projeto vale o mesmo que para skills (ver README, seção Variáveis): peça com variáveis ou privada recebe `.gitignore` próprio e o `acs` recusa instalar se já houver arquivo versionado. Para agentes e rules, que são um arquivo só, a proteção equivalente é uma entrada ancorada no `.gitignore` do projeto gerenciada pelo `acs` (a definir na implementação). A declaração de variáveis também passa a ser um `acs.json` ao lado (a definir para peças de arquivo único).
- Validação: nome com prefixo, frontmatter, linha de fonte da verdade, varredura de dados pessoais (`scan.sh` e `ac-personal-data-remover`).

## Segurança
- Subagente tem ferramentas e prompt: **nunca** colocar token, cookie ou caminho pessoal no texto. Credenciais por variável de ambiente.
- Subagente pode ganhar permissão de ferramenta ampla (shell, escrita). O `acs validate` deve **avisar** quando o campo de ferramentas liberar mais do que leitura, para a decisão ser consciente.
- Rule roda sempre e em todo projeto onde está instalada: revisar com mais rigor que uma skill e evitar rule que dependa de contexto pessoal.

## Por que hooks ficam de fora (por enquanto)
Hook executa **código** em eventos (antes de uma ferramenta, ao salvar). O formato difere bastante entre ferramentas, instalar de forma automática muda o comportamento do computador e um erro pode bloquear ou vazar. Só reavaliar depois que agentes e rules estiverem estáveis, com revisão explícita antes de cada instalação.

## Ordem sugerida
1. Subagentes só para Claude (formato mais simples), com `validate`, lockfile e testes.
2. Rules para Claude (`~/.claude/rules`).
3. Alvo Codex (bloco em `AGENTS.md`) e Cursor (`.mdc`), depois de confirmar os formatos.
4. Migrar uma peça real de cada tipo para testar, como foi feito com `ac-ticket-buyer`.
