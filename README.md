# ac-skills

[![Manutenção semanal](https://github.com/DouglasFantoni/ac-skills/actions/workflows/maintenance.yml/badge.svg)](https://github.com/DouglasFantoni/ac-skills/actions/workflows/maintenance.yml)
[![CodeQL](https://github.com/DouglasFantoni/ac-skills/actions/workflows/codeql.yml/badge.svg)](https://github.com/DouglasFantoni/ac-skills/actions/workflows/codeql.yml)
[![Licença: MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-blue.svg)](LICENSE)

Skills de agentes de IA (Claude, Cursor e Codex) da AffinityCode, versionadas e organizadas por categoria, mais o instalador `acs`. Toda skill do repositório usa o prefixo `ac-`.

Projeto pessoal, público como referência e para quem quiser aproveitar. Nenhum dado pessoal vive aqui: as skills usam variáveis `{{AC_*}}` que cada pessoa preenche no próprio computador (veja [Variáveis](#variáveis-dados-pessoais-fora-do-repo)).

**Começando:** clone o repo, rode `cd cli && pnpm install && pnpm build` e depois `node cli/dist/index.js install ac-ticket-buyer` (troque pela skill que quiser). Detalhes em [Instalador](#instalador-acs).

## Fonte da verdade

**Este repositório é a única fonte da verdade das skills.** As cópias nos agentes (Claude, Cursor, Codex) são geradas pelo instalador e não devem ser editadas.

```
editar no repo  ->  commitar  ->  acs update  ->  skill atualizada nos agentes
```

- Nunca altere a skill direto na pasta do agente: o `acs update` recusa sobrescrever cópia alterada (drift) e avisa.
- Cada cópia instalada leva um `.acs-source.json` apontando para o repo, e todo `SKILL.md` traz o aviso "Fonte da verdade" (conferido por `acs validate`).
- Skills enviadas ao Claude.ai por upload também derivam daqui.

> **Aviso de segurança.** Este repositório é público. **Nunca** commite: tokens, chaves ou certificados; senhas; CPF/CNPJ ou documentos; endereços; e-mails pessoais; números de cartão ou conta; IDs de pedido ou de fila; dados de carteira e finanças; caminhos com nome de usuário. Dado pessoal fica fora do repo (variável de ambiente ou config local) e a skill apenas referencia o nome. O hook de pre-commit roda `scripts/scan.sh` (e o gitleaks, se instalado), mas isso **não é garantia**: revise o diff.

## Estrutura

```
skills/
  <categoria>/
    <ac-nome-da-skill>/
      SKILL.md        (obrigatório)
      scripts/        references/   assets/   (opcionais)
docs/conventions.md
cli/                  (instalador acs)
AGENTS.md / CLAUDE.md (regras para agentes)
scripts/scan.sh       (varredura de dados sensíveis)
.githooks/pre-commit
.gitleaks.toml
```

## Categorias

| Pasta | Uso |
|---|---|
| `dev` | Programação, revisão de código, DevOps |
| `finance` | Finanças e investimentos |
| `home` | Casa, compras, planejamento |
| `ads` | Anúncios e marketplaces |
| `marketing` | Marketing e conteúdo |
| `leisure` | Lazer, ingressos, viagens |

A categoria existe só para organizar o repositório. Na instalação, cada skill vai para uma pasta própria (`<agente>/skills/<nome>/`), sem a categoria, porque os agentes descobrem skills em um único nível. Por isso o nome da skill é único no repo inteiro.

## Skills

| Skill | Categoria | Versão |
|---|---|---|
| `ac-marketplace-lister` | ads | 0.1.2 |
| `ac-personal-data-remover` | dev | 0.4.0 |
| `ac-plan-reviewer` | dev | 0.1.1 |
| `ac-review-orchestrator` | dev | 0.1.0 |
| `ac-skills-manager` | dev | 0.1.2 |
| `ac-website-scrapper` | dev | 0.1.0 |
| `ac-analise-fatura-cartao` | finance | 0.1.1 |
| `ac-carteira-investidor10` | finance | 0.1.1 |
| `ac-validador-recomendacoes-b3` | finance | 0.1.1 |
| `ac-3d-model-finder` | home | 0.1.0 |
| `ac-anycubic-print` | home | 0.1.0 |
| `ac-compras-supermercado` | home | 0.1.1 |
| `ac-daily-tasks` | home | 0.1.1 |
| `ac-gasometro-plano-de-corte` | home | 0.1.1 |
| `ac-mooble-planner` | home | 0.1.1 |
| `ac-ticket-buyer` | leisure | 0.1.2 |
| `ac-linkedin-publisher` | marketing | 0.1.0 |

## Instalador (`acs`)

CLI em TypeScript, sem dependências de runtime, que **copia** a skill pedida (modo único, igual no WSL2 e no Windows) e registra um lockfile com hash em `~/.skills-manager/lock.json`.

```bash
cd cli && pnpm install && pnpm build        # uma vez
node cli/dist/index.js --help               # ou: pnpm link --global  ->  acs --help

acs install ac-ticket-buyer                 # só essa skill (aceita também: ticket-buyer)
acs install --category leisure              # uma categoria
acs list                                    # estado em cada agente (ok, outdated, modified...)
acs update                                  # propaga o que mudou no repo
acs remove ac-ticket-buyer
acs validate                                # nomes, frontmatter e aviso de fonte da verdade
acs where                                   # ambiente e diretórios de destino
```

- Alvos: `claude` (`~/.claude/skills`), `codex` (`~/.agents/skills`, o local documentado pelo Codex) e `cursor` (`~/.cursor/skills`). O padrão é `claude,codex`, porque o Cursor já lê esses diretórios (evita skill duplicada). Use `--target all` para incluir o Cursor.
- **Global ou por projeto:** sem flag, instala no home do usuário (vale em todo projeto). Com `--project` (dentro da pasta do projeto, ou `--project-dir <pasta>`), instala em `.claude/skills`, `.agents/skills` e `.cursor/skills` do projeto. O `acs` recusa `--project` no home e dentro do repo ac-skills. Se a mesma skill existir nos dois níveis, o Claude Code dá prioridade à pessoal (global).
- WSL2: por padrão instala no home Linux. `--home both` instala também no home do Windows (`/mnt/c/Users/<usuario>`), descoberto via interop; `--home windows` só no Windows. Rodando no Windows nativo, instala no home do Windows.
- Observação: o Cursor lê `.claude/skills` e `.agents/skills`; com o padrão ele enxerga a mesma skill duas vezes (uma por pasta). Se isso incomodar, instale só em um alvo (`--target claude`).
- Destinos dentro de um repositório git (um projeto, ou `~/.claude` em symlink para um repo de dotfiles): skill com variáveis recebe `.gitignore` próprio e a instalação é recusada se já houver arquivo versionado nela. Destinos que caem dentro do repo `ac-skills` (inclusive por symlink) são recusados.
- Instalações antigas do Codex em `~/.codex/skills`: `acs update --migrate` move para `~/.agents/skills`. Projeto apagado do disco: `acs remove --stale` limpa o lock. `acs remove` age em todos os homes (restrinja o agente com `--target`).
- Variáveis de configuração do próprio `acs`: `AC_SKILLS_REPO` (raiz do repo, em vez de `--repo`) e `AC_SKILLS_STATE` (pasta de `lock.json` e `vars.json`; padrão `~/.skills-manager`).
- Segurança: `acs update` e `acs remove` não tocam em cópia alterada direto no agente nem em pasta que o `acs` não instalou, a menos que você use `--force`. `--dry-run` mostra o que seria feito.
- Claude Desktop e Claude.ai recebem skills por upload (zip) da conta, não por pasta. Um comando `pack` entra numa próxima etapa.

## Variáveis (dados pessoais fora do repo)

O repo guarda só placeholders `{{AC_NOME}}`. Cada skill declara o que usa em `acs.json` (na raiz da skill):

```json
{
  "variables": { "AC_FULL_NAME": { "description": "Nome usado nos formulários", "example": "Maria Exemplo" } },
  "env": { "GITHUB_TOKEN": { "description": "token lido em runtime (nunca renderizado)" } }
}
```

- **Valores**, por precedência: `.acs/vars.json` do projeto > variável de ambiente (só nomes declarados) > `~/.skills-manager/vars.json` (global). O `acs install/update` preenche os placeholders na cópia instalada e o drift é calculado sobre o conteúdo já preenchido, por instalação.
- `acs validate` confere `acs.json` x uso: placeholder usado e não declarado é erro; declarado e não usado é aviso; `AC_SECRET_*` como placeholder é erro. O `example` nunca pode ser um valor real.
- **Segredos** nunca são renderizados nem guardados: a skill lê a variável de ambiente declarada em `env` em runtime.
- Variável sem valor: em terminal o `acs install` pergunta; com `--no-prompt` (agentes, CI) falha listando só os **nomes**.
- Comandos: `acs vars [--json]` (declaradas, origem e o que falta; nunca valores), `acs vars --template` (JSON por skill, sem valores), `acs vars set AC_NOME [--project] [--force]` e `acs vars unset`. O valor nunca é argumento: em terminal o `acs` pede **sem eco**; sem terminal (agente) ele vem do stdin. No bash, `read -rs v && printf '%s' "$v" | acs vars set AC_NOME` evita deixar o valor no histórico; no PowerShell 5.1 defina `$OutputEncoding = [Text.UTF8Encoding]::new()` antes de usar pipe (acentos viram `?` no padrão). `--project`/`--project-dir` em `vars set/unset` grava em `.acs/vars.json` do projeto. Valores com quebra de linha ou caractere de controle são recusados, e `.acs/` versionado no git do projeto também.
- Projeto: `.acs/vars.json` nasce com um `.acs/.gitignore` (`*`); a pasta de uma skill com variáveis instalada no projeto leva um `.gitignore` próprio, e o `acs` recusa instalar se já houver arquivo dela versionado. Mesmo ignorados pelo git, os valores ficam no disco do projeto: evite em repositório compartilhado com agentes na nuvem.
- `\{{AC_X}}` com **uma** barra é texto literal (documentação). Barras antes do placeholder contam em pares: cada par vira uma barra e uma sobrando torna o placeholder literal (caminho Windows: barra dobrada antes da variável; o `ac-personal-data-remover` já grava assim).
- Para limpar uma skill existente use `ac-personal-data-remover`; para instalar e preencher valores pelo agente, `ac-skills-manager`.
- Limitação conhecida: o `audit` do remover só conhece o `vars.json` global; valores que existem só em `.acs/vars.json` não entram na auditoria.

## Roadmap

1. Fundação: estrutura, aviso de segurança, scan de dados sensíveis (feito)
2. Primeira skill migrada como teste: `ac-ticket-buyer` (feito)
3. CLI `acs`: `install`, `update`, `remove`, `list`, `validate`, `where`, modo cópia, WSL2 e Windows, lockfile com hash (feito)
4. `pack` (zip para upload no Claude.ai), `doctor`, `diff` entre repo e cópia instalada, check de CI (`validate` + `scan` + `cmp` do `tm-buy.js`)
5. Migração das demais skills; auditoria de histórico antes de tornar público (feito)
6. Variáveis declaradas, camadas global/projeto, `--project` e `ac-skills-manager` (feito)
7. Além de skills: subagentes e rules (proposta em `docs/features/agents-and-rules.md`; hooks ficam de fora por enquanto)

## Contribuindo

Issues e PRs são bem-vindos, sem garantia de merge: é um projeto pessoal. Veja `AGENTS.md`, `docs/conventions.md` e o template de PR. Depois de clonar, ative o hook: `git config core.hooksPath .githooks`.

Vulnerabilidade ou dado pessoal exposto: veja [SECURITY.md](SECURITY.md) (não abra issue pública).

## CI/CD

Veja [docs/ci.md](docs/ci.md). Localmente: `sh scripts/check.sh`.

## Licença

[MIT](LICENSE) © 2026 Douglas Fantoni.
