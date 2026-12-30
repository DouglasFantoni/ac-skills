import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';

const script = resolve(fileURLToPath(import.meta.url), '..', '..', '..', 'scripts', 'needs-tests.mjs');
// cada caso abre varios processos do git; no Windows isso passa do timeout padrao
const SLOW = { timeout: 30_000 };
let root: string;

const git = (...args: string[]) =>
  execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'user.name=Teste', '-c', 'user.email=teste@example.com', ...args], { cwd: root, stdio: 'pipe' });
const write = (path: string, body = `${path}\n`) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), body);
};
const commit = () => {
  git('add', '-A');
  git('commit', '-q', '--allow-empty', '-m', 'x');
};
const run = (...args: string[]) => spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8' });
/** Aplica a mudança num commit sobre a base e devolve o que o script imprime. */
const needs = (change: () => void) => {
  git('reset', '-q', '--hard', 'base');
  change();
  commit();
  const r = run('base');
  expect(r.status).toBe(0);
  return r.stdout.trim();
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'acs-needstests-'));
  git('init', '-q');
  write('README.md');
  write('cli/src/a.ts');
  write('skills/dev/ac-sem/SKILL.md');
  write('skills/dev/ac-com/SKILL.md');
  write('skills/dev/ac-com/scripts/run.mjs');
  write('skills/dev/ac-com/tests/run.test.mjs');
  commit();
  git('tag', 'base');
}, SLOW.timeout);
afterEach(() => rmSync(root, { recursive: true, force: true }));

it('docs e skill sem tests não precisam dos testes', SLOW, () => {
  expect(needs(() => { write('docs/x.md'); write('skills/dev/ac-sem/SKILL.md', 'novo\n'); })).toBe('false');
});
it('cli, skill com tests e ac-personal-data-remover precisam', SLOW, () => {
  expect(needs(() => write('cli/x'))).toBe('true');
  expect(needs(() => write('skills/dev/ac-com/scripts/run.mjs', 'novo\n'))).toBe('true');
  expect(needs(() => write('skills/dev/ac-personal-data-remover/SKILL.md'))).toBe('true');
});
it('remoção de tests/ precisa', SLOW, () => {
  expect(needs(() => rmSync(join(root, 'skills/dev/ac-com/tests'), { recursive: true }))).toBe('true');
});
it('rename conta a origem', SLOW, () => {
  expect(needs(() => { mkdirSync(join(root, 'docs')); git('mv', 'cli/src/a.ts', 'docs/a.ts'); })).toBe('true');
});
it('caminho com acento em cli/ precisa', SLOW, () => {
  expect(needs(() => write('cli/ação.ts'))).toBe('true');
});
it('diff vazio precisa', SLOW, () => {
  expect(needs(() => undefined)).toBe('true');
});
it('falha sem imprimir "false" com ref inexistente ou sem argumento', SLOW, () => {
  const bad = run('nao-existe');
  expect(bad.status).not.toBe(0);
  expect(bad.stdout).not.toContain('false');
  expect(run().status).toBe(2);
});
