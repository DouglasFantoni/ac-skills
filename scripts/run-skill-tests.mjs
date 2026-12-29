#!/usr/bin/env node
// Roda os testes das skills (skills/<categoria>/<nome>/tests/*.test.mjs). Falha se nao achar nenhum:
// "node --test" com um glob vazio termina com 0 e deixaria o CI verde sem testar nada.
// Uso: node scripts/run-skill-tests.mjs [raiz]
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(process.argv[2] ?? join(import.meta.dirname, '..'), 'skills');
const dirs = (path) => readdirSync(path, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => join(path, d.name));
const files = (existsSync(root) ? dirs(root) : [])
  .flatMap(dirs)
  .map((skill) => join(skill, 'tests'))
  .filter((d) => existsSync(d))
  .flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.test.mjs')).map((f) => join(d, f)));

if (!files.length) {
  console.error(`nenhum teste de skill encontrado em ${root}`);
  process.exit(1);
}
console.log(`${files.length} arquivo(s) de teste de skill`);
process.exit(spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' }).status ?? 1);
