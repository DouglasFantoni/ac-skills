import { join } from 'node:path';
import type { TargetId } from './types.js';

export const ALL_TARGETS: TargetId[] = ['claude', 'cursor', 'codex'];
/** Cursor já lê ~/.claude/skills (e os diretórios do Codex); por isso ele não entra no padrão (evita skill duplicada). */
export const DEFAULT_TARGETS: TargetId[] = ['claude', 'codex'];

const TARGET_DIRS: Record<TargetId, string[]> = {
  claude: ['.claude', 'skills'],
  cursor: ['.cursor', 'skills'],
  // Codex documenta .agents/skills (usuário e repositório); ~/.codex/skills não é o local oficial.
  codex: ['.agents', 'skills'],
};

export function targetDir(home: string, target: TargetId): string {
  return join(home, ...TARGET_DIRS[target]);
}

export function parseTargets(csv: string | undefined): TargetId[] {
  if (!csv) return DEFAULT_TARGETS;
  if (csv === 'all') return ALL_TARGETS;
  const out: TargetId[] = [];
  for (const part of csv.split(',').map((s) => s.trim()).filter(Boolean)) {
    if (!(ALL_TARGETS as string[]).includes(part)) throw new Error(`target desconhecido: "${part}" (use claude, cursor, codex ou all)`);
    if (!out.includes(part as TargetId)) out.push(part as TargetId);
  }
  return out;
}
