#!/bin/sh
# Falha se uma skill foi alterada sem AUMENTAR metadata.version no SKILL.md.
# Uso: sh scripts/check-skill-versions.sh <ref-base>   (ex.: origin/main)
# Skill nova (inexistente na base) e skill removida passam.
set -u
BASE="${1:?informe a ref base, ex.: origin/main}"
TOP=$(git rev-parse --show-toplevel 2>/dev/null) && [ -n "$TOP" ] || { echo "nao e um repositorio git" >&2; exit 2; }
cd "$TOP" || exit 2
git rev-parse --verify --quiet "$BASE" >/dev/null || { echo "ref base nao encontrada: $BASE" >&2; exit 2; }

version_of() { # $1=ref $2=arquivo ; versao lida so do frontmatter (entre os dois '---')
  git show "$1:$2" 2>/dev/null | tr -d '\r' | awk '
    NR==1 && $0!="---" { exit }
    NR>1 && $0=="---" { exit }
    /^[[:space:]]*version:[[:space:]]*/ { sub(/^[[:space:]]*version:[[:space:]]*/, ""); gsub(/["'"'"']/, ""); print; exit }'
}

FAIL=0
CHANGED=$(git diff --name-only "$BASE"...HEAD -- skills/ | sed -n 's|^\(skills/[^/]*/[^/]*\)/.*|\1|p' | sort -u)
for dir in $CHANGED; do
  md="$dir/SKILL.md"
  git cat-file -e "$BASE:$md" 2>/dev/null || continue   # skill nova
  git cat-file -e "HEAD:$md" 2>/dev/null || continue    # skill removida
  old=$(version_of "$BASE" "$md"); new=$(version_of HEAD "$md")
  if [ -z "$new" ]; then
    echo "::error file=$md::sem metadata.version no frontmatter"; FAIL=1; continue
  fi
  top=$(printf '%s\n%s\n' "$old" "$new" | sort -V | tail -n 1)
  if [ "$old" = "$new" ] || [ "$top" != "$new" ]; then
    echo "::error file=$md::$dir mudou: versao deve AUMENTAR (base $old, atual $new)."
    FAIL=1
  else
    echo "ok  $dir  $old -> $new"
  fi
done
[ "$FAIL" -eq 0 ] && echo "versoes de skills ok"
exit "$FAIL"
