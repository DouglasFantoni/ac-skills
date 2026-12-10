import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Arquivo que o instalador grava na cópia instalada (fora do hash e nunca copiado do repo). */
export const MARKER_FILE = '.acs-source.json';
export const IGNORED = new Set(['.git', 'node_modules', '.DS_Store', 'Thumbs.db', MARKER_FILE]);

export function listFiles(dir: string, rel = ''): string[] {
  const out: string[] = [];
  for (const ent of readdirSync(join(dir, rel), { withFileTypes: true })) {
    if (IGNORED.has(ent.name)) continue;
    // .gitignore na raiz da skill é gerado pelo acs (instalação por projeto): fora do hash
    if (!rel && ent.name === '.gitignore') continue;
    const r = rel ? `${rel}/${ent.name}` : ent.name;
    if (ent.isDirectory()) out.push(...listFiles(dir, r));
    else if (ent.isFile()) out.push(r);
  }
  return out.sort();
}

export function hashDir(dir: string): string {
  const h = createHash('sha256');
  for (const rel of listFiles(dir)) {
    h.update(rel);
    h.update('\0');
    h.update(createHash('sha256').update(readFileSync(join(dir, rel))).digest());
  }
  return h.digest('hex');
}

/** Mesmo algoritmo de hashDir, sobre arquivos já em memória (conteúdo renderizado). */
export function hashEntries(files: Map<string, Buffer>): string {
  const h = createHash('sha256');
  for (const rel of [...files.keys()].sort()) {
    h.update(rel);
    h.update('\0');
    h.update(createHash('sha256').update(files.get(rel) as Buffer).digest());
  }
  return h.digest('hex');
}
