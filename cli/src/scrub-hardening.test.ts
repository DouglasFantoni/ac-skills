import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRUB = fileURLToPath(new URL('../../skills/dev/ac-personal-data-remover/scripts/scrub.mjs', import.meta.url));
const NAME = ['Maria', 'Falsa', 'Teste'].join(' ');
const CPF = `${['111', '222', '333'].join('.')}-96`; // DV valido: CPF com DV invalido e tratado como ficticio

let tmp: string;
let state: string;
const run = (args: string[], input?: string, cwd?: string) =>
  spawnSync('node', [SCRUB, ...args], {
    encoding: 'utf8',
    input,
    cwd,
    env: { ...process.env, HOME: tmp, USERPROFILE: tmp, AC_SKILLS_STATE: state },
  });
const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'scrub-h-'));
  state = join(tmp, 'state');
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

describe('scrub.mjs endurecido', () => {
  it('set: exige --force para sobrescrever, recusa controle e AC_SKILLS_*', () => {
    expect(run(['set', 'AC_FULL_NAME'], NAME).status).toBe(0);
    const again = run(['set', 'AC_FULL_NAME'], 'Outro Nome');
    expect(again.status).not.toBe(0);
    expect(again.stderr).toMatch(/--force/);
    expect(again.stderr).not.toContain('Outro Nome');
    expect(run(['set', 'AC_FULL_NAME', '--force'], 'Outro Nome').status).toBe(0);
    expect(run(['set', 'AC_OUTRA'], 'a\u0000b').status).not.toBe(0);
    expect(run(['set', 'AC_SKILLS_REPO'], 'x').status).not.toBe(0);
  });

  it('lê vars.json com BOM', () => {
    mkdirSync(state, { recursive: true });
    writeFileSync(join(state, 'vars.json'), `﻿${JSON.stringify({ AC_FULL_NAME: NAME })}`);
    const r = run(['vars']);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('AC_FULL_NAME');
    expect(r.stdout).not.toContain(NAME);
  });

  it('apply --write preserva o BOM do arquivo', () => {
    const dir = join(tmp, 'alvo');
    mkdirSync(dir);
    const f = join(dir, 'x.ps1');
    writeFileSync(f, `﻿Write-Host "${NAME}"\n`);
    run(['set', 'AC_FULL_NAME'], NAME);
    const scan = run(['scan', dir]);
    expect(scan.status).toBeLessThanOrEqual(1);
    const ids = [...scan.stdout.matchAll(/^([0-9a-f]{8})\s/gm)].map((m) => m[1]).join(',');
    expect(run(['apply', dir, '--write', '--ids', ids]).status).toBe(0);
    const bytes = readFileSync(f);
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(bytes.toString('utf8')).toContain('{{AC_FULL_NAME}}');
  });

  it('ids são HMAC com chave local (600) e a máscara não mostra dígitos de CPF', () => {
    const dir = join(tmp, 'alvo2');
    mkdirSync(dir);
    writeFileSync(join(dir, 'a.md'), `cpf ${CPF}\n`);
    const out = run(['scan', dir]).stdout;
    expect(out).not.toContain('111');
    const id = /^([0-9a-f]{8})\s+cpf/m.exec(out)?.[1];
    expect(id).toBeTruthy();
    expect(readdirSync(state)).toContain('scrub.key');
    // sem a chave, sha256(kind\0valor) não reproduz o id
    const naive = execFileSync('node', ['-e', `console.log(require('crypto').createHash('sha256').update('cpf\\0'+process.argv[1]).digest('hex').slice(0,8))`, CPF], { encoding: 'utf8' }).trim();
    expect(naive).not.toBe(id);
  });

  it('verify --staged lê o blob do index e não imprime o valor; .scrubignore exclui caminhos', () => {
    run(['set', 'AC_FULL_NAME'], NAME);
    const proj = join(tmp, 'repo');
    mkdirSync(proj);
    git(proj, 'init', '-q');
    writeFileSync(join(proj, 'nota com espaço.md'), `oi ${NAME}\n`);
    git(proj, 'add', '-A');
    writeFileSync(join(proj, 'nota com espaço.md'), 'limpo\n'); // disco limpo, index sujo
    const bad = run(['verify', '--staged', '.'], undefined, proj);
    expect(bad.status).toBe(1);
    expect(bad.stdout).toContain('nota com espaço.md:1');
    expect(bad.stdout + bad.stderr).not.toContain(NAME);
    writeFileSync(join(proj, '.scrubignore'), '# fixtures\nnota com espaço.md\n');
    git(proj, 'add', '-A');
    expect(run(['verify', '--staged', '.'], undefined, proj).status).toBe(0);
  });
});
