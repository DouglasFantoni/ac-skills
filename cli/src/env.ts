import { execFileSync } from 'node:child_process';
import { homedir, release } from 'node:os';
import type { Home } from './types.js';

export type Runtime = 'windows' | 'wsl' | 'linux' | 'macos';
export type HomeChoice = 'auto' | 'linux' | 'windows' | 'both';

export function detectRuntime(): Runtime {
  if (process.platform === 'win32') return 'windows';
  if (process.platform === 'darwin') return 'macos';
  if (release().toLowerCase().includes('microsoft') || process.env.WSL_DISTRO_NAME) return 'wsl';
  return 'linux';
}

/** Dentro do WSL: descobre o home do Windows via interop (cmd.exe + wslpath). */
export function windowsHomeFromWsl(): string | null {
  try {
    const raw = execFileSync('cmd.exe', ['/c', 'echo %USERPROFILE%'], {
      encoding: 'utf8',
      cwd: '/mnt/c',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (!raw || raw.includes('%')) return null;
    return execFileSync('wslpath', ['-u', raw], { encoding: 'utf8' }).trim() || null;
  } catch {
    return null;
  }
}

export interface HomeDeps {
  runtime: Runtime;
  nativeHome: string;
  windowsHome: () => string | null;
}

export function defaultHomeDeps(): HomeDeps {
  return { runtime: detectRuntime(), nativeHome: homedir(), windowsHome: windowsHomeFromWsl };
}

export function resolveHomes(choice: HomeChoice, deps: HomeDeps = defaultHomeDeps()): Home[] {
  const { runtime, nativeHome } = deps;
  if (runtime === 'windows') {
    if (choice === 'linux' || choice === 'both') throw new Error('--home linux/both só faz sentido dentro do WSL.');
    return [{ label: 'windows', path: nativeHome }];
  }
  if (runtime !== 'wsl') {
    if (choice === 'windows' || choice === 'both') throw new Error('--home windows/both só faz sentido dentro do WSL.');
    return [{ label: 'native', path: nativeHome }];
  }
  const linux: Home = { label: 'linux', path: nativeHome };
  const getWindows = (): Home => {
    const p = deps.windowsHome();
    if (!p) throw new Error('Não consegui descobrir o home do Windows (interop do WSL desativado?).');
    return { label: 'windows', path: p };
  };
  if (choice === 'windows') return [getWindows()];
  if (choice === 'both') return [linux, getWindows()];
  return [linux];
}
