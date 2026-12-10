import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { readJsonFile } from './json.js';
import type { Lock, LockEntry } from './types.js';

export function defaultLockFile(): string {
  const state = process.env.AC_SKILLS_STATE ?? join(homedir(), '.skills-manager');
  return join(state, 'lock.json');
}

const TARGETS = ['claude', 'cursor', 'codex'];
const HOMES = ['linux', 'windows', 'native', 'project'];
const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** Entrada com formato válido; senão, erro sem citar o conteúdo (o lock decide o que o acs pode apagar). */
function checkEntry(e: Partial<LockEntry>, file: string): LockEntry {
  if (!isStr(e.skill) || !isStr(e.dir) || !isStr(e.hash) || !TARGETS.includes(e.target as string) || !HOMES.includes(e.home as string)) {
    throw new Error(`Lockfile inválido (entrada malformada): ${file}`);
  }
  return { ...e, scope: e.scope === 'project' ? 'project' : 'global', projectRoot: e.projectRoot ?? null } as LockEntry;
}

export function readLock(file: string): Lock {
  if (!existsSync(file)) return { version: 2, installs: [] };
  let raw: { version?: number; installs?: unknown };
  try {
    raw = readJsonFile(file) as typeof raw;
  } catch {
    throw new Error(`Lockfile inválido (JSON malformado): ${file}`);
  }
  if (!raw || (raw.version !== 1 && raw.version !== 2) || !Array.isArray(raw.installs)) {
    throw new Error(`Lockfile inválido ou de uma versão mais nova do acs (atualize o dist): ${file}`);
  }
  return { version: 2, installs: (raw.installs as Partial<LockEntry>[]).map((e) => checkEntry(e, file)) };
}

/** Instalação do Codex no caminho antigo (~/.codex/skills); o oficial é ~/.agents/skills. */
export const isLegacyCodex = (e: LockEntry): boolean => e.target === 'codex' && /[\\/]\.codex[\\/]skills[\\/][^\\/]+$/.test(e.dir);

export function writeLock(file: string, lock: Lock): void {
  mkdirSync(dirname(file), { recursive: true });
  if (existsSync(file)) {
    try {
      const prev = readJsonFile(file) as { version?: number };
      const backup = join(dirname(file), 'lock.v1.json');
      if (prev.version === 1 && !existsSync(backup)) copyFileSync(file, backup);
    } catch {
      /* lock ilegível: não faz backup */
    }
  }
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(lock, null, 2)}\n`);
  renameSync(tmp, file);
}

const pidAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'; // existe, só não é nosso
  }
};

/**
 * Trava simples entre processos (agente e usuário rodando acs ao mesmo tempo): arquivo criado com wx contendo o PID.
 * Dono morto (processo encerrado no meio, ex.: pipe fechado) ou trava com mais de 2 min é removida. Devolve a função que libera.
 */
export async function acquireLock(file: string): Promise<() => void> {
  mkdirSync(dirname(file), { recursive: true });
  const lockPath = `${file}.lock`;
  for (let i = 0; i < 100; i++) {
    try {
      const fd = openSync(lockPath, 'wx');
      writeSync(fd, String(process.pid));
      let released = false;
      const release = (): void => {
        if (released) return;
        released = true;
        try {
          closeSync(fd);
        } catch {
          /* já fechado */
        }
        rmSync(lockPath, { force: true });
        process.removeListener('exit', release);
      };
      process.on('exit', release); // saída inesperada (process.exit, erro não tratado)
      return release;
    } catch {
      try {
        const owner = Number.parseInt(readFileSync(lockPath, 'utf8'), 10);
        const old = Date.now() - statSync(lockPath).mtimeMs > 120_000;
        if (old || (Number.isInteger(owner) && owner > 0 && !pidAlive(owner))) rmSync(lockPath, { force: true });
      } catch {
        /* sumiu entre as chamadas */
      }
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error(`outro acs está usando o lockfile (${lockPath}); se nenhum acs estiver rodando, apague esse arquivo`);
}

export const findEntry = (lock: Lock, dir: string): LockEntry | undefined => lock.installs.find((e) => e.dir === dir);

export function upsertEntry(lock: Lock, entry: LockEntry): void {
  const i = lock.installs.findIndex((e) => e.dir === entry.dir);
  if (i >= 0) lock.installs[i] = entry;
  else lock.installs.push(entry);
}

export function dropEntry(lock: Lock, dir: string): void {
  lock.installs = lock.installs.filter((e) => e.dir !== dir);
}
