// Roda os testes Python dos scripts da skill (test_scripts.py, so biblioteca padrao).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';

const python = process.platform === 'win32' ? 'python' : 'python3';
const found = spawnSync(python, ['--version']).status === 0;

test('scripts Python da skill', { skip: !found && !process.env.CI && `${python} nao encontrado` }, () => {
  assert.ok(found, `${python} nao encontrado`);
  const run = spawnSync(python, ['-I', '-B', join(import.meta.dirname, 'test_scripts.py')], { encoding: 'utf-8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});
