import { execFileSync } from 'node:child_process';

export interface GitInfo {
  commit: string | null;
  dirty: boolean;
}

export function gitInfo(repoRoot: string): GitInfo {
  const run = (args: string[]): string =>
    execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  let commit: string | null = null;
  let dirty = false;
  try {
    commit = run(['rev-parse', '--short', 'HEAD']);
  } catch {
    /* repo sem commits */
  }
  try {
    dirty = run(['status', '--porcelain']).length > 0;
  } catch {
    /* fora de um repo git */
  }
  return { commit, dirty };
}
