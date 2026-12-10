# Convenções

## Fonte da verdade
O repositório é a única fonte da verdade. Altere a skill aqui, commite e rode `acs update`; nunca edite a cópia instalada no agente. Todo `SKILL.md` precisa conter a linha `> **Fonte da verdade:** ...` logo após o frontmatter (o `acs validate` falha sem ela).

## Nome
- Prefixo `ac-`, minúsculas e hífens: `ac-ticket-buyer`.
- O nome da pasta é igual ao campo `name` do `SKILL.md`.
- Único no repositório inteiro (a categoria não faz parte do nome instalado).

## Frontmatter do SKILL.md
```yaml
---
name: ac-exemplo
description: O que faz e quando usar (é isso que dispara a skill).
metadata:
  category: dev          # igual à pasta em skills/
  visibility: private    # private | public
  version: 0.1.0         # semver; suba ao alterar
---
```
Campos próprios ficam dentro de `metadata` para não quebrar nenhum agente.

## Visibilidade
- `private` é o padrão. Só vira `public` depois de revisão manual do conteúdo e do histórico.
- A versão pública do repo só deve publicar skills `public`.

## Dados pessoais
- Nada de dados reais em exemplos: use placeholders (`01/01`, `<slug>`, `usuario`).
- Configuração pessoal fica fora do repo (variável de ambiente ou `~/.skills-manager/`).
- Rode `sh scripts/scan.sh --all` antes de abrir qualquer coisa ao público.

## Variáveis

- Dado pessoal vira `{{AC_NOME}}` (maiúsculas e `_`); o valor fica em `~/.skills-manager/vars.json` (global), `.acs/vars.json` (projeto) ou no ambiente, nunca no repo.
- Toda skill que usa variáveis tem `acs.json` na raiz declarando `variables` (placeholders `AC_*`, com `description` e `example` FALSO) e `env` (variáveis de ambiente lidas em runtime, como tokens). O `acs validate` exige que o que é usado esteja declarado.
- Segredo usa `AC_SECRET_*` apenas como marcador de pendência: não é renderizado e o `acs` recusa instalar skill com esse placeholder. A skill lê de variável de ambiente em runtime e declara em `env`.
- Para escrever o placeholder como **texto** dentro de uma skill (documentação), ponha **uma** barra invertida antes das chaves; ela some na instalação. Ao mostrar esse escape no texto instalado, use três barras (a renderização lê as barras em pares: uma sobra e protege o placeholder). Duas barras antes do placeholder significam uma barra literal mais o valor. Fora de `skills/` (README, docs, AGENTS.md) nada é renderizado: escreva o placeholder sem barra.
- Barra invertida literal antes de variável (caminho Windows) é escrita dobrada: o render lê as barras em pares.
- Use `ac-personal-data-remover` para converter dados existentes e `acs vars` para conferir. Instalação e preenchimento de valores pelo agente: `ac-skills-manager`.

## Arquivos duplicados
- `ac-ticket-buyer`: `scripts/tm-buy.js` e `extension/tm-buy.js` devem ser idênticos (a extensão precisa da cópia dentro da própria pasta). Confira com `cmp`. `acs update` copia a pasta inteira, então a duplicata é instalada junto. A ideia é um check de CI.

## Fluxo para alterar uma skill
1. Editar em `skills/<categoria>/<ac-nome>/` e subir `metadata.version`.
2. `node cli/dist/index.js validate` e `sh scripts/scan.sh --all`.
3. Commitar.
4. `acs update` para propagar aos agentes.

## Fluxo para migrar uma skill
1. Copiar para `skills/<categoria>/<ac-nome>/`.
2. Ajustar frontmatter (`name`, `metadata`) e incluir o aviso de fonte da verdade.
3. Trocar dados reais por placeholders.
4. `sh scripts/scan.sh --all` e revisar o diff.
5. Registrar na tabela de skills do README.
