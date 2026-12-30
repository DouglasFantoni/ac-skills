# CI/CD

Tudo roda no GitHub Actions. Quase todos os gates rodam local com `sh scripts/check.sh` (exceto matriz de SO, título do PR, CodeQL e gitleaks no histórico).

## Workflows

| Arquivo | Quando | O que faz |
|---|---|---|
| `pr-title.yml` | PR aberto, reaberto ou editado | título em Conventional Commits |
| `ci.yml` | PR, merge queue, manual | um job de verificações, testes em Linux e Windows com Node 22 (só quando o PR precisa) e o agregador `CI ok` |
| `test.yml` | chamado por outros workflows | testes reutilizáveis: typecheck, build, vitest, `acs validate` e testes das skills, na matriz de SO x Node recebida |
| `maintenance.yml` | segunda-feira, manual | auditoria de dependências (bloqueia), desatualizadas, scan, `scrub audit`, gitleaks no histórico e testes em Linux e Windows com Node 22 e 24 |
| `macos.yml` | segunda-feira, manual | testes em macOS com Node 22 e 24 |
| `codeql.yml` | PR, semanal | CodeQL (JS/TS e Actions). Só roda com o repo público; privado fica "skipped" |
| `release.yml` | tag `vX.Y.Z` | confere tag x `cli/package.json`, build, testes, tarball do `acs` + `SHA256SUMS` + atestado de procedência |
| `dependabot.yml` | semanal | atualiza actions e dependências do `cli/` (espera 7 dias antes de propor) |

Não há CI no push da `main`: o PR já foi validado, e o que ele não cobre (macOS, Node 24, histórico inteiro, audit bloqueante) roda na semana.

## Gates do `ci.yml`

Os gates rápidos ficam num job único, **Verificações** (cada job arredonda os minutos para cima). Depois do build, os gates rodam mesmo que um anterior falhe.

- **Build e skills**: `pnpm install --frozen-lockfile`, `pnpm build` e `acs validate`.
- **Versões**: skill alterada exige `version` MAIOR no frontmatter (`scripts/check-skill-versions.sh`, só em PR); título do PR em `pr-title.yml`.
- **Segurança**: `scripts/scan.sh --all`, `scrub audit` (FAIL bloqueia; vale também para histórico de qualquer branch), gitleaks nos commits do PR (pulado em merge queue; sem upload de SARIF), cópias do `tm-buy.js` idênticas.
- **Lint**: actionlint e shellcheck.
- **Dependências**: `pnpm audit --audit-level high` só avisa (advisory novo não trava PR alheio); o bloqueio é no `maintenance.yml`, com `--audit-level low`.

### Quando os testes rodam

Em PR, `scripts/needs-tests.mjs` olha os arquivos alterados (rename conta a origem e o destino) e pede os testes se algum estiver em:

- `cli/`, `scripts/`, `.github/workflows/`, `.node-version` ou `.gitattributes`;
- `skills/dev/ac-personal-data-remover/` (o `scrub.mjs` é testado pelo vitest do `cli/`);
- uma skill com pasta `tests/`, inclusive quando o PR remove essa pasta.

Diff vazio também roda os testes, e erro do git faz o job falhar (nunca pula os testes por engano). Em merge queue e execução manual os testes sempre rodam. O job `test` tem Linux e Windows com Node 22.

Efeitos conhecidos do CI enxuto:

- Mudança só em skill sem `tests/` é validada no Linux; no Windows, só no semanal.
- O `pr-title.yml` não roda em push novo: um título reprovado deixa de aparecer nos checks do commit mais recente. Confira o título antes do merge.
- O CodeQL não roda em push na `main`: a base de comparação dos PRs e a aba Security podem ficar até 7 dias atrasadas.

## Manutenção e macOS numa branch

```
gh workflow run maintenance.yml --ref <branch>
gh workflow run macos.yml --ref <branch>
```

O GitHub só aceita a execução manual de um workflow que já exista na branch padrão. Em repo público, ele também desativa os `schedule` após 60 dias sem atividade; reative na aba Actions.

## Regras de segurança dos workflows

- `permissions: contents: read` por padrão; escrita só no job de release (e `security-events: write` no CodeQL).
- `persist-credentials: false` em todo checkout.
- Nunca `pull_request_target`; título de PR passa por `env:`, nunca interpolado em script.
- Actions de terceiros fixadas por SHA (versão em comentário); as do GitHub por tag major. O Dependabot mantém as duas atualizadas.

## Branch protection (configurar no GitHub; não dá para versionar)

Já aplicada na `main` (PR obrigatório, check `CI ok`, histórico linear, sem force push nem deleção). Em Settings > Branches, a regra é:

1. Require a pull request before merging (1 aprovação se houver mais gente; sozinho, pode ficar 0).
2. Require status checks: **`CI ok`** (basta ele; cobre as verificações e a matriz). Ele aceita os testes pulados só quando a detecção respondeu `false`. Marque "up to date before merging".
   - Não use `paths:` no gatilho do `ci.yml`: o workflow não rodaria e o `CI ok` obrigatório ficaria pendente para sempre.
   - Não torne o check do título obrigatório: o `pr-title.yml` não escuta `synchronize`. Se precisar torná-lo obrigatório, devolva esse tipo antes.
3. Require conversation resolution; Require linear history; Block force pushes e deletions.
4. Não ative "Require review from Code Owners" com um único dono: o autor não aprova o próprio PR.
5. Se usar merge queue, o `ci.yml` já escuta `merge_group`.

Em Settings > Code security: secret scanning, push protection e Dependabot alerts (ativos). A tag `v*` fica protegida por ruleset e o environment `release` existe, restrito a tags `v*`.

## Release

1. Suba `version` em `cli/package.json` (PR normal).
2. Antes da tag, rode `maintenance.yml` e `macos.yml` na `main` (`gh workflow run ... --ref main`) e espere passarem.
3. `git tag vX.Y.Z && git push origin vX.Y.Z` (o commit precisa estar na `main`; tag com `-` vira pré-release).
4. O workflow usa o environment `release` (crie em Settings > Environments, com revisores se o plano permitir), publica `acs-vX.Y.Z.tgz` e `SHA256SUMS`, e o atestado de procedência só quando o repo for público.

O tarball traz só o executável: precisa de `--repo` ou `AC_SKILLS_REPO` apontando para um clone. As skills não vão no release. Recomendado: ruleset protegendo as tags `v*`.
