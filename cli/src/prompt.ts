import { createInterface } from 'node:readline/promises';
import type { Missing } from './varscmd.js';

export type Prompter = (q: Missing) => Promise<string | undefined>;

/** Pergunta cada variável faltante uma vez; resposta vazia pula. Devolve os nomes que continuam sem valor. */
export async function fillMissing(missing: Missing[], ask: Prompter, save: (name: string, value: string) => void): Promise<string[]> {
  const still: string[] = [];
  for (const m of missing) {
    const answer = (await ask(m))?.trim();
    if (!answer) {
      still.push(m.name);
      continue;
    }
    save(m.name, answer);
  }
  return still;
}

/** Só pergunta com terminal de verdade (entrada e saída), fora de CI e sem --no-prompt. */
export function canPrompt(opts: { noPrompt: boolean; dryRun: boolean }): boolean {
  return !opts.noPrompt && !opts.dryRun && !!process.stdin.isTTY && !!process.stdout.isTTY && !(process.env.CI && process.env.CI !== 'false' && process.env.CI !== '0');
}

export function readlinePrompter(): Prompter {
  return async (q) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      const hint = q.example ? ` (ex.: ${q.example})` : '';
      return await rl.question(`${q.name} - ${q.description}${hint}\n> `);
    } finally {
      rl.close();
    }
  };
}

/** Lê uma linha do terminal sem eco (modo raw). Só chamar com TTY. Ctrl+C cancela. */
export function readSecretLine(promptText: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    process.stdout.write(promptText);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let buf = '';
    const done = (fn: () => void): void => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener('data', onData);
      process.stdout.write('\n');
      fn();
    };
    const onData = (chunk: string): void => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') return done(() => resolve(buf));
        if (ch === '\u0003') return done(() => reject(new Error('cancelado')));
        if (ch === '\u007f' || ch === '\b') buf = buf.slice(0, -1);
        else buf += ch;
      }
    };
    stdin.on('data', onData);
  });
}
