import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';

/** Windows e /mnt/<letra>/ (drvfs no WSL) não distinguem maiúsculas. */
const norm = (p: string): string => (process.platform === 'win32' || /^\/mnt\/[a-z]\//i.test(p) ? p.toLowerCase() : p);

export function isInside(child: string, parent: string): boolean {
  const c = norm(child);
  const p = norm(parent);
  return c === p || c.startsWith(p.endsWith(sep) ? p : p + sep);
}

/** Raiz do projeto: --project-dir, senão a raiz do repositório git do diretório atual, senão o diretório atual. */
export function resolveProjectRoot(dir: string | undefined, cwd: string = process.cwd()): string {
  let base: string;
  try {
    base = realpathSync(resolve(dir ?? cwd));
  } catch {
    throw new Error(`pasta do projeto não existe: ${dir ?? cwd}`);
  }
  if (dir) return base;
  try {
    const top = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: base, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return top ? realpathSync(top) : base;
  } catch {
    return base;
  }
}

/** Recusa raízes em que a instalação "por projeto" cairia no diretório global ou dentro do repo ac-skills. */
export function assertProjectRoot(root: string, forbidden: { homes: string[]; repoRoot: string }): void {
  const real = (p: string): string => {
    try {
      return realpathSync(p);
    } catch {
      return resolve(p);
    }
  };
  for (const h of forbidden.homes) {
    if (norm(real(h)) === norm(root)) throw new Error('--project não pode apontar para o home do usuário (cairia na instalação global). Entre na pasta do projeto ou use --project-dir.');
  }
  // WSL sem interop: o home do Windows não está na lista; recusa /mnt/<letra>/Users/<usuário> exato
  if (/^\/mnt\/[a-z]\/users\/[^/]+$/i.test(root)) throw new Error('--project não pode apontar para o home do Windows (cairia na instalação global).');
  if (isInside(root, real(forbidden.repoRoot))) {
    throw new Error('--project não pode apontar para dentro do repositório ac-skills: valores pessoais seriam renderizados no repo.');
  }
}

/** Arquivos versionados pelo git dentro de um caminho. Vazio se não é repo; erro se o git não está instalado (não falha aberto). */
export function trackedFiles(root: string, path: string): string[] {
  try {
    const out = execFileSync('git', ['-C', root, 'ls-files', '--', path], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return out.split('\n').filter(Boolean);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new Error('git não encontrado: não consigo conferir se há arquivos versionados. Instale o git.');
    return [];
  }
}

/** Raiz do worktree git que contém o caminho (já resolvido por realpath), ou null. Sobe até a primeira pasta existente. */
export function gitWorktreeOf(path: string): string | null {
  let dir = path;
  for (let i = 0; i < 64 && !existsSync(dir); i++) {
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
  try {
    const top = execFileSync('git', ['-C', realpathSync(dir), 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return top ? realpathSync(top) : null;
  } catch {
    return null;
  }
}

/** realpath do caminho, resolvendo o pai mais próximo que exista (o destino pode não existir ainda). */
export function realPathLoose(p: string): string {
  const abs = resolve(p);
  const rest: string[] = [];
  let cur = abs;
  for (let i = 0; i < 64; i++) {
    try {
      return rest.length ? join(realpathSync(cur), ...rest.reverse()) : realpathSync(cur);
    } catch {
      const up = dirname(cur);
      if (up === cur) return abs;
      rest.push(basename(cur));
      cur = up;
    }
  }
  return abs;
}
