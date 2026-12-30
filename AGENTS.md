# Regras para agentes neste repositório

## Este repositório é a fonte da verdade das skills

- As skills vivem aqui, em `skills/<categoria>/<ac-nome>/`. As cópias dentro de `~/.claude/skills`, `~/.agents/skills`, `~/.cursor/skills` (e no Windows) são **geradas** pelo instalador.
- **Nunca edite a cópia instalada.** Toda alteração em uma skill é feita **primeiro aqui**, depois commitada, e só então propagada com `acs update`.
- Cópias instaladas têm um `.acs-source.json` (`managedBy: ac-skills`). Se você encontrar esse arquivo, a skill pertence a este repo: localize-a em `skills/` e edite lá.
- `acs update` recusa sobrescrever uma cópia alterada direto no agente (drift). Quando isso acontecer, leve a alteração para o repo e só depois use `acs update --force`.
- A skill instalada pelo agente também pode existir no Claude.ai (upload manual). A versão do repo é a referência; o upload é derivado dela.

## Fluxo de alteração

1. Editar em `skills/<categoria>/<ac-nome>/` (suba `metadata.version`).
2. `pnpm -C cli build` (quando o CLI mudar) e `node cli/dist/index.js validate` (a partir da raiz do repo).
3. `sh scripts/scan.sh --all` (dados sensíveis) e revisar o diff.
4. Commitar.
5. `acs update` para propagar aos agentes.

## Segurança (repo será público)

Nada de tokens, senhas, CPF/CNPJ, endereços, e-mails pessoais, IDs de pedido ou fila, dados financeiros ou caminhos com nome de usuário. Use placeholders. Veja `README.md` e `docs/conventions.md`.

## Convenções

Prefixo `ac-` em todas as skills, nome único no repo, todo `SKILL.md` com o aviso "Fonte da verdade". `acs validate` confere isso.

## Variáveis e dados pessoais
- Nunca escreva valor pessoal no repo: use `{{AC_NOME}}`, declare em `acs.json` da skill e defina o valor fora do repo (`acs vars set`, pelo stdin). Segredos: variável de ambiente em runtime (declare em `env`), nunca placeholder.
- Instalação por projeto (`acs ... --project`) nunca dentro deste repo nem no home; não use `git add -f` em pasta instalada.
- Antes de commitar, rode `acs vars`, `acs validate` e `sh scripts/scan.sh --staged`. Para limpar arquivos existentes use a skill `ac-personal-data-remover`.

## Antes de abrir PR

Rode `sh scripts/check.sh`. Skill alterada exige bump de `version`. Título do PR em Conventional Commits. Detalhes em `docs/ci.md`.
No PR os testes rodam em Linux e Windows com Node 22; macOS e Node 24 só no semanal (`macos.yml` e `maintenance.yml`).
