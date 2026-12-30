#!/usr/bin/env node
// Diz se o PR precisa da matriz de testes: imprime "true" ou "false" no stdout (diagnostico no stderr).
// Uso: node scripts/needs-tests.mjs <ref-base>   (ex.: origin/main)
// Erro do git termina com codigo != 0 e nunca vira "false".
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const base = process.argv[2];
if (!base) {
  console.error('uso: node scripts/needs-tests.mjs <ref-base>');
  process.exit(2);
}

const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const root = git(['rev-parse', '--show-toplevel'], process.cwd()).replace(/\r?\n$/, '');
// --no-renames: um rename aparece como remocao + adicao, entao a origem tambem conta.
const files = git(['diff', '--name-only', '--no-renames', '-z', `${base}...HEAD`], root).split('\0').filter(Boolean);

const ALWAYS = [
  /^cli\//,
  /^scripts\//,
  /^\.github\/workflows\//,
  /^\.node-version$/,
  /^\.gitattributes$/,
  /^skills\/dev\/ac-personal-data-remover\//, // o scrub.mjs tem testes no vitest do cli
  /^skills\/[^/]+\/[^/]+\/tests\//,
];
const inSkillWithTests = (file) => {
  const skill = /^(skills\/[^/]+\/[^/]+)\//.exec(file)?.[1];
  return skill !== undefined && existsSync(join(root, skill, 'tests'));
};

const hit = files.find((f) => ALWAYS.some((re) => re.test(f)) || inSkillWithTests(f));
const needed = files.length === 0 || hit !== undefined;
if (!files.length) console.error('diff vazio: roda os testes');
else if (needed) console.error(`roda os testes por causa de: ${JSON.stringify(hit)}`);
else console.error(`${files.length} arquivo(s) alterado(s), nenhum exige os testes`);
console.log(String(needed));
