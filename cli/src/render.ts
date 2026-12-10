import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { listFiles } from './hash.js';
import { SECRET_PREFIX, placeholderRe, type Vars } from './vars.js';

const BINARY_EXT = /\.(png|jpe?g|gif|ico|webp|pdf|zip|gz|xz|7z|woff2?|ttf|eot|mp[34]|wav|exe|dll|bin)$/i;

export interface Built {
  /** Conteúdo final de cada arquivo (variáveis já substituídas). */
  files: Map<string, Buffer>;
  /** Nomes de variáveis referenciadas (sem as escapadas). */
  used: Set<string>;
  /** Referenciadas e sem valor. */
  missing: string[];
  /** Placeholders AC_SECRET_*: nunca renderizados. */
  secrets: string[];
}

export function isText(rel: string, buf: Buffer): boolean {
  return !BINARY_EXT.test(rel) && !buf.subarray(0, 8000).includes(0);
}

/** Lê a skill do repo e renderiza as variáveis. Não escreve nada. */
export function buildSkillFiles(dir: string, vars: Vars): Built {
  const files = new Map<string, Buffer>();
  const used = new Set<string>();
  const missing = new Set<string>();
  const secrets = new Set<string>();
  for (const rel of listFiles(dir)) {
    const buf = readFileSync(join(dir, rel));
    if (!isText(rel, buf)) {
      files.set(rel, buf);
      continue;
    }
    const text = buf.toString('utf8');
    const out = text.replace(placeholderRe(), (match: string, slashes: string, name: string) => {
      const lit = '\\'.repeat(slashes.length >> 1);
      if (slashes.length % 2) return `${lit}{{${name}}}`;
      used.add(name);
      if (name.startsWith(SECRET_PREFIX)) {
        secrets.add(name);
        return match;
      }
      const value = vars[name];
      if (value === undefined) {
        missing.add(name);
        return match;
      }
      return lit + value;
    });
    files.set(rel, out === text ? buf : Buffer.from(out, 'utf8'));
  }
  return { files, used, missing: [...missing].sort(), secrets: [...secrets].sort() };
}
