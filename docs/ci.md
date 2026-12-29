# CI/CD

Tudo roda no GitHub Actions. Quase todos os gates rodam local com `sh scripts/check.sh` (exceto matriz de SO, título do PR, CodeQL e gitleaks no histórico).

## Workflows

| Arquivo | Quando | O que faz |
|---|---|---|
| `pr-title.yml` | PR (inclui edição do título) | título em Conventional Commits |
| `ci.yml` | push em `main`, PR, merge queue | versões das skills, testes (Linux e Windows x Node 22/24; macOS informativo, fora do `CI ok`), segurança e privacidade, auditoria de dependências, lint de workflows/shell, job agregador `CI ok` |
| `codeql.yml` | push, PR, semanal | CodeQL (JS/TS e Actions). Só roda com o repo público; privado fica "skipped" |
| `release.yml` | tag `vX.Y.Z` | confere tag x `cli/package.json`, build, testes, tarball do `acs` + `SHA256SUMS` + atestado de procedência |
| `maintenance.yml` | segunda-feira | auditoria completa, gitleaks no histórico, dependências desatualizadas |
| `dependabot.yml` | semanal | atualiza actions e dependências do `cli/` (espera 7 dias antes de propor) |

## Gates do `ci.yml`

- **Convenções**: skill alterada exige `version` MAIOR no frontmatter (`scripts/check-skill-versions.sh`); título do PR em `pr-title.yml`.
- **Testes**: `pnpm install --frozen-lockfile`, typecheck, build, vitest, `acs validate` e os testes das skills que têm `tests/` (`node scripts/run-skill-tests.mjs`, que falha se não achar nenhum).
- **Segurança**: `scripts/scan.sh --all`, `scrub audit` (FAIL bloqueia; vale também para histórico de qualquer branch), gitleaks nos commits do push/PR (pulado em merge queue; sem upload de SARIF), cópias do `tm-buy.js` idênticas.
- **Dependências**: `pnpm audit --audit-level high` (em PR só avisa; bloqueia no push da `main`).
- **Lint**: actionlint e shellcheck.

## Regras de segurança dos workflows

- `permissions: contents: read` por padrão; escrita só no job de release (e `security-events: write` no CodeQL).
- `persist-credentials: false` em todo checkout.
- Nunca `pull_request_target`; título de PR passa por `env:`, nunca interpolado em script.
- Actions por tag major; o Dependabot mantém atualizadas. Para endurecer mais, fixe por SHA.

## Branch protection (configurar no GitHub; não dá para versionar)

Já aplicada na `main` (PR obrigatório, check `CI ok`, histórico linear, sem force push nem deleção). Em Settings > Branches, a regra é:

1. Require a pull request before merging (1 aprovação se houver mais gente; sozinho, pode ficar 0).
2. Require status checks: **`CI ok`** (basta ele; cobre a matriz inteira). Marque "up to date before merging".
3. Require conversation resolution; Require linear history; Block force pushes e deletions.
4. Não ative "Require review from Code Owners" com um único dono: o autor não aprova o próprio PR.
5. Se usar merge queue, o `ci.yml` já escuta `merge_group`.

Em Settings > Code security: secret scanning, push protection e Dependabot alerts (ativos). A tag `v*` fica protegida por ruleset e o environment `release` existe, restrito a tags `v*`.

## Release

1. Suba `version` em `cli/package.json` (PR normal).
2. `git tag vX.Y.Z && git push origin vX.Y.Z` (o commit precisa estar na `main`; tag com `-` vira pré-release).
3. O workflow usa o environment `release` (crie em Settings > Environments, com revisores se o plano permitir), publica `acs-vX.Y.Z.tgz` e `SHA256SUMS`, e o atestado de procedência só quando o repo for público.

O tarball traz só o executável: precisa de `--repo` ou `AC_SKILLS_REPO` apontando para um clone. As skills não vão no release. Recomendado: ruleset protegendo as tags `v*`.
