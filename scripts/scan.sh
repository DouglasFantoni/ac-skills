#!/bin/sh
# Varredura de dados sensiveis/pessoais. POSIX sh (WSL, Git Bash, Linux, macOS).
# Uso: scripts/scan.sh --staged   (arquivos no index; usado pelo pre-commit)
#      scripts/scan.sh --all      (todos os arquivos versionaveis do repo)
# Complementa o gitleaks (.gitleaks.toml); nao o substitui. Revise o diff sempre.
set -u
MODE="${1:---all}"
TOP=$(git rev-parse --show-toplevel 2>/dev/null) && [ -n "$TOP" ] || { echo "[scan] erro: nao e um repositorio git; nao varri nada (falha fechada)" >&2; exit 2; }
cd "$TOP" || exit 2

if [ "$MODE" = "--staged" ]; then
  FILES=$(git diff --cached --name-only --diff-filter=ACMR)
else
  FILES=$( (git ls-files; git ls-files --others --exclude-standard) | sort -u )
fi
[ -z "$FILES" ] && exit 0

PATTERNS='ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|Bearer [A-Za-z0-9._-]{20,}|[0-9]{3}\.[0-9]{3}\.[0-9]{3}-[0-9]{2}|[0-9]{2}\.[0-9]{3}\.[0-9]{3}/[0-9]{4}-[0-9]{2}|[A-Za-z]:\\Users\\[A-Za-z0-9._-]+|/home/[a-z][a-z0-9_-]+/|(password|passwd|senha|secret|token|api[_-]?key)[[:space:]]*[:=][[:space:]]*["'"'"']?[A-Za-z0-9/+_.-]*[0-9][A-Za-z0-9/+_.-]{6,}'
EMAIL='[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}'
FOUND=0
ERRF=$(mktemp "${TMPDIR:-/tmp}/acs-scan.XXXXXX") || exit 2
trap 'rm -f "$ERRF"' EXIT
# nunca imprime o conteudo achado (so arquivo:linha): o log do terminal/CI nao pode virar vazamento
report() { # $1=arquivo $2=tipo ; stdin = "linha:conteudo"
  cut -d: -f1 | sed "s|^|    $1:|; s|\$| ($2)|"
}
printf '%s\n' "$FILES" | while IFS= read -r f; do
  [ -f "$f" ] || continue
  case "$f" in *.png|*.jpg|*.jpeg|*.gif|*.ico|*.zip|*.gz) continue;; esac
  case "$f" in scripts/scan.sh|.gitleaks.toml) continue;; esac
  # --staged le o blob do index (o que vai para o commit), nao o arquivo em disco
  if [ "$MODE" = "--staged" ]; then
    HITS=$(git show ":$f" 2>/dev/null | sed 's#skills/home/#skills/H/#g' | grep -nEI "$PATTERNS" | grep -vE '/home/(user|you|name|username)/')
    MAILS=$(git show ":$f" 2>/dev/null | grep -nEIo "$EMAIL" | grep -vE 'noreply@|@example\.(com|org|net)')
  else
    HITS=$(sed 's#skills/home/#skills/H/#g' -- "$f" 2>/dev/null | grep -nEI "$PATTERNS" | grep -vE '/home/(user|you|name|username)/')
    MAILS=$(grep -nEIo "$EMAIL" -- "$f" 2>/dev/null | grep -vE 'noreply@|@example\.(com|org|net)')
  fi
  if [ -n "$HITS$MAILS" ]; then
    echo "[scan] possivel dado sensivel em: $f"
    [ -n "$HITS" ] && echo "$HITS" | report "$f" padrao
    [ -n "$MAILS" ] && echo "$MAILS" | report "$f" email
    echo "FOUND" >&2
  fi
done 2>"$ERRF"
if grep -q FOUND "$ERRF" 2>/dev/null; then FOUND=1; fi
rm -f "$ERRF"
if [ "$FOUND" -eq 1 ]; then
  echo "[scan] BLOQUEADO. Remova o dado (use variavel de ambiente/config local) ou, se for falso positivo, ajuste o padrao. O conteudo achado nao e impresso."
  exit 1
fi
echo "[scan] ok"
