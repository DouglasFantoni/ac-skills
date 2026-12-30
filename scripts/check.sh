#!/bin/sh
# Gates do CI, localmente (aqui o pnpm audit high bloqueia; no PR so avisa). Uso: sh scripts/check.sh   (da raiz do repo)
# Requer Node 22+ e pnpm (ou npm). Nao instala nada globalmente.
set -eu
TOP=$(git rev-parse --show-toplevel 2>/dev/null) || { echo "rode dentro do clone git do repo" >&2; exit 2; }
cd "$TOP"
step() { printf '\n== %s\n' "$1"; }

step "cli: dependencias"
command -v pnpm >/dev/null 2>&1 || { echo "pnpm necessario (corepack enable)" >&2; exit 2; }
(cd cli && pnpm install --frozen-lockfile)
step "cli: audit"; (cd cli && pnpm audit --audit-level high)
step "cli: typecheck"; (cd cli && npx tsc -p tsconfig.json)
step "cli: build"; (cd cli && npx tsc -p tsconfig.build.json)
step "cli: testes"; (cd cli && npx vitest run)
step "skills: validate"; node cli/dist/index.js validate
if git rev-parse --verify --quiet origin/main >/dev/null; then step "skills: versoes vs origin/main"; sh scripts/check-skill-versions.sh origin/main; fi
step "skills: testes"; node scripts/run-skill-tests.mjs
step "privacidade: scan.sh"; sh scripts/scan.sh --all
step "privacidade: scrub audit"; node skills/dev/ac-personal-data-remover/scripts/scrub.mjs audit .
step "ticket-buyer: copias do tm-buy.js"; cmp skills/leisure/ac-ticket-buyer/scripts/tm-buy.js skills/leisure/ac-ticket-buyer/extension/tm-buy.js
if command -v shellcheck >/dev/null 2>&1; then
  step "shellcheck"; shellcheck -s sh scripts/*.sh .githooks/pre-commit
else
  echo "(shellcheck nao instalado: pulei)"
fi
if command -v gitleaks >/dev/null 2>&1; then
  step "gitleaks"; gitleaks detect --config .gitleaks.toml --redact --no-banner
else
  echo "(gitleaks nao instalado: pulei)"
fi
if command -v actionlint >/dev/null 2>&1; then step "actionlint"; actionlint; else echo "(actionlint nao instalado: pulei)"; fi
printf '\nTudo certo.\n'
