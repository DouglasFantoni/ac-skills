import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';

const script = resolve(fileURLToPath(import.meta.url), '..', '..', '..', 'scripts', 'run-skill-tests.mjs');
let root: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'acs-skilltests-')); });
afterEach(() => rmSync(root, { recursive: true, force: true }));
const run = () => spawnSync(process.execPath, [script, root], { encoding: 'utf8' }).status;
const addTest = (body: string) => {
  const dir = join(root, 'skills', 'dev', 'ac-x', 'tests');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'x.test.mjs'), `import { test } from 'node:test';\ntest('x', () => { ${body} });\n`);
};

// cada run() abre processos do node (e o node --test abre outro); no Windows passa do padrão do vitest
it('falha quando não há nenhum teste de skill', { timeout: 30_000 }, () => {
  expect(run()).toBe(1);
  mkdirSync(join(root, 'skills', 'dev', 'ac-x'), { recursive: true });
  expect(run()).toBe(1);
});
it('devolve o resultado dos testes encontrados', { timeout: 30_000 }, () => {
  addTest('');
  expect(run()).toBe(0);
  addTest("throw new Error('quebrou')");
  expect(run()).toBe(1);
});
