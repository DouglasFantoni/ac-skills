export type FmValue = string | Record<string, string>;
export type Frontmatter = Record<string, FmValue>;

const KEY = /^([A-Za-z0-9_-]+):[ \t]*(.*)$/;

function unquote(value: string): string {
  const t = value.trim();
  if (t.length >= 2 && ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")))) {
    return t.slice(1, -1);
  }
  return t;
}

/** Parser mínimo de frontmatter YAML (suficiente para SKILL.md): chaves simples, `metadata:` aninhado e blocos `>`/`|`. */
export function parseFrontmatter(source: string): Frontmatter | null {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (!text.startsWith('---\n')) return null;
  // fecha com uma linha que é só "---" (não casa "----" nem "--- texto"); aceita frontmatter vazio
  const m = /\n---[ \t]*(?:\n|$)/.exec(text.slice(3));
  if (!m) return null;
  const end = 3 + m.index;

  const lines = (end > 4 ? text.slice(4, end) : '').split('\n');
  const out: Frontmatter = {};
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    i++;
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const m = KEY.exec(line);
    if (!m) continue;
    const key = m[1] as string;
    const rest = (m[2] ?? '').trim();

    if (/^[>|][+-]?$/.test(rest)) {
      const buf: string[] = [];
      while (i < lines.length && ((lines[i] ?? '').startsWith(' ') || !(lines[i] ?? '').trim())) {
        buf.push((lines[i] ?? '').trim());
        i++;
      }
      out[key] = rest.startsWith('>') ? buf.join(' ').replace(/\s+/g, ' ').trim() : buf.join('\n').trim();
    } else if (rest === '') {
      const nested: Record<string, string> = {};
      while (i < lines.length && (lines[i] ?? '').startsWith(' ')) {
        const nm = KEY.exec((lines[i] ?? '').trim());
        if (nm) nested[nm[1] as string] = unquote(nm[2] ?? '');
        i++;
      }
      out[key] = nested;
    } else {
      out[key] = unquote(rest);
    }
  }
  return out;
}
