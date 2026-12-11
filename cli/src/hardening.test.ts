import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Ctx, installSkill, removeInstalled, updateInstalled } from './core.js';
import { acquireLock, readLock, writeLock } from './lock.js';
import { parseFrontmatter } from './frontmatter.js';
import { discoverSkills } from './skills.js';
import { targetDir } from './targets.js';
import type { Lock } from './types.js';
import { invalidValue, loadVars, resolveVars, setVar } from './vars.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = resolve(HERE, '..', 'dist', 'index.js');
const NOTICE = '> **Fonte da verdade:** teste.';
const skillMd = (name: string, body = '', vis = 'private') =>
  `---\nname: ${name}\ndescription: Skill de teste.\nmetadata:\n  category: dev\n  visibility: ${vis}\n  version: 0.1.0\n---\n\n${NOTICE}\n\n# ${name}\n${body}`;
const SYMLINKS = process.platform !== 'win32'; // symlink no Windows exige privilégio: o cenário é coberto no Linux/macOS
const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

let tmp: string;
let repo: string;
let state: string;
let home: string;
const saved: Record<string, string | undefined> = {};

function mkSkill(name: string, body = '', vars: string[] = [], vis = 'private'): void {
  const dir = join(repo, 'skills', 'dev', name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), skillMd(name, body, vis));
  if (vars.length) writeFileSync(join(dir, 'acs.json'), JSON.stringify({ variables: Object.fromEntries(vars.map((v) => [v, { description: `d ${v}`, example: 'falso' }])) }));
}
const mkRepoDir = (name: string): string => {
  const p = join(tmp, name);
  mkdirSync(p, { recursive: true });
  git(p, 'init', '-q');
  git(p, 'config', 'user.name', 'Teste Fake');
  git(p, 'config', 'user.email', 'fake@example.com');
  return p;
};
const ctx = (): Ctx => ({
  repoRoot: repo,
  force: false,
  dryRun: false,
  git: { commit: 'abc1234', dirty: false },
  vars: {},
  varsFor: (root) => resolveVars({ projectRoot: root, declared: new Set(['AC_FULL_NAME']), env: {} }).values,
});
const run = (args: string[], input?: string, cwd?: string) =>
  spawnSync('node', [CLI, ...args], {
    encoding: 'utf8',
    input,
    cwd,
    env: { ...process.env, HOME: home, USERPROFILE: home, AC_SKILLS_STATE: state, AC_SKILLS_REPO: repo, CI: '1', AC_FULL_NAME: '' },
  });

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'acs-hard-'));
  repo = join(tmp, 'repo');
  state = join(tmp, 'state');
  home = join(tmp, 'home');
  mkdirSync(repo, { recursive: true });
  mkdirSync(home, { recursive: true });
  for (const k of ['AC_SKILLS_STATE', 'AC_FULL_NAME', 'AC_SKILLS_REPO']) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  process.env.AC_SKILLS_STATE = state;
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  rmSync(tmp, { recursive: true, force: true });
});

describe('valores (M1)', () => {
  it('recusa quebra de linha e controle, sem citar o valor', () => {
    expect(invalidValue('Nome\nallowed-tools: Bash(*)')).toMatch(/quebra de linha/);
    expect(invalidValue('a\tb')).toMatch(/controle/);
    expect(() => setVar('AC_FULL_NAME', 'x\ny', { scope: 'global' })).toThrow(/quebra de linha/);
    try {
      setVar('AC_FULL_NAME', 'segredo-xyz\nzzz', { scope: 'global' });
    } catch (e) {
      expect((e as Error).message).not.toContain('segredo-xyz');
    }
  });
  it('recusa valor ruim vindo do ambiente e de arquivo editado à mão', () => {
    expect(() => resolveVars({ env: { AC_FULL_NAME: 'a\nb' }, declared: new Set(['AC_FULL_NAME']) })).toThrow(/ambiente/);
    mkdirSync(state, { recursive: true });
    writeFileSync(join(state, 'vars.json'), JSON.stringify({ AC_FULL_NAME: 'a\nb' }));
    expect(() => loadVars()).toThrow(/quebra de linha/);
  });
  it('recusa .acs/vars.json versionado no projeto', () => {
    const proj = mkRepoDir('p');
    mkdirSync(join(proj, '.acs'));
    writeFileSync(join(proj, '.acs', 'vars.json'), JSON.stringify({ AC_FULL_NAME: 'Falso' }));
    git(proj, 'add', '-f', '.acs/vars.json');
    expect(() => resolveVars({ projectRoot: proj, declared: new Set(['AC_FULL_NAME']), env: {} })).toThrow(/versionado/);
  });
});

describe('BOM (M5)', () => {
  it('lê vars.json, lock.json e acs.json com BOM', () => {
    mkdirSync(state, { recursive: true });
    writeFileSync(join(state, 'vars.json'), `﻿${JSON.stringify({ AC_FULL_NAME: 'Maria Falsa' })}`);
    expect(loadVars().AC_FULL_NAME).toBe('Maria Falsa');
    writeFileSync(join(state, 'lock.json'), `﻿${JSON.stringify({ version: 2, installs: [] })}`);
    expect(readLock(join(state, 'lock.json')).installs).toEqual([]);
    mkSkill('ac-bom', 'x {{AC_FULL_NAME}}\n', ['AC_FULL_NAME']);
    const f = join(repo, 'skills', 'dev', 'ac-bom', 'acs.json');
    writeFileSync(f, `﻿${readFileSync(f, 'utf8')}`);
    expect(discoverSkills(repo)[0]?.issues).toEqual([]);
  });
});

describe('destino em repo git (A1)', () => {
  it.skipIf(!SYMLINKS)('~/.claude em symlink para dotfiles: ignora no git e marcador sem caminho absoluto', () => {
    mkSkill('ac-d', 'oi {{AC_FULL_NAME}}\n', ['AC_FULL_NAME']);
    setVar('AC_FULL_NAME', 'Maria Falsa', { scope: 'global' });
    const dot = mkRepoDir('dotfiles');
    mkdirSync(join(dot, 'claude'), { recursive: true });
    symlinkSync(join(dot, 'claude'), join(home, '.claude'));
    const skill = discoverSkills(repo)[0]!;
    const r = installSkill(ctx(), { version: 2, installs: [] }, skill, { dest: join(targetDir(home, 'claude'), 'ac-d'), home: 'linux', target: 'claude' });
    expect(r.status).toBe('installed');
    expect(git(dot, 'status', '--porcelain', '-uall')).not.toContain('SKILL.md');
    const marker = readFileSync(join(dot, 'claude', 'skills', 'ac-d', '.acs-source.json'), 'utf8');
    expect(marker).not.toContain(repo);
  });
  it.skipIf(!SYMLINKS)('recusa destino que cai dentro do repo ac-skills (por symlink)', () => {
    mkSkill('ac-r', 'x {{AC_FULL_NAME}}\n', ['AC_FULL_NAME']);
    setVar('AC_FULL_NAME', 'Maria Falsa', { scope: 'global' });
    mkdirSync(join(repo, 'trap'));
    symlinkSync(join(repo, 'trap'), join(home, '.claude'));
    const r = installSkill(ctx(), { version: 2, installs: [] }, discoverSkills(repo)[0]!, { dest: join(targetDir(home, 'claude'), 'ac-r'), home: 'linux', target: 'claude' });
    expect(r.status).toBe('error');
    expect(r.message).toMatch(/dentro do repositório/);
  });
});

describe('remoção segura (M3)', () => {
  it('não apaga caminho do lock que não é uma instalação do acs, nem com --force', () => {
    const victim = join(tmp, 'meus-dados');
    mkdirSync(victim);
    writeFileSync(join(victim, 'importante.txt'), 'x');
    const entry = { skill: 'meus-dados', target: 'claude' as const, home: 'linux' as const, dir: victim, version: '0.1.0', hash: 'h', commit: null, dirty: false, installedAt: '', scope: 'global' as const, projectRoot: null };
    const lock: Lock = { version: 2, installs: [entry] };
    const r = removeInstalled({ ...ctx(), force: true }, lock, entry);
    expect(r.status).toBe('error');
    expect(existsSync(join(victim, 'importante.txt'))).toBe(true);
  });
  it('lock com entrada malformada é recusado', () => {
    mkdirSync(state, { recursive: true });
    writeFileSync(join(state, 'lock.json'), JSON.stringify({ version: 2, installs: [{ dir: '/' }] }));
    expect(() => readLock(join(state, 'lock.json'))).toThrow(/malformada/);
  });
});

describe('migração do Codex (M4)', () => {
  it('update avisa no caminho legado e --migrate move para .agents/skills', () => {
    mkSkill('ac-m', 'oi\n');
    const skill = discoverSkills(repo)[0]!;
    const lock: Lock = { version: 2, installs: [] };
    const old = join(home, '.codex', 'skills', 'ac-m');
    expect(installSkill(ctx(), lock, skill, { dest: old, home: 'linux', target: 'codex' }).status).toBe('installed');
    const plain = updateInstalled(ctx(), lock, [skill], {});
    expect(plain[0]?.message).toMatch(/--migrate/);
    const moved = updateInstalled(ctx(), lock, [skill], { migrate: true });
    expect(moved.some((r) => r.dir === join(home, '.agents', 'skills', 'ac-m') && r.status === 'installed')).toBe(true);
    expect(existsSync(old)).toBe(false);
    expect(lock.installs.map((e) => e.dir)).toEqual([join(home, '.agents', 'skills', 'ac-m')]);
  });
});

describe('escrita e travas', () => {
  it('não deixa pasta temporária visível ao lado da skill', () => {
    mkSkill('ac-w', 'oi\n');
    const skill = discoverSkills(repo)[0]!;
    const dest = join(home, '.claude', 'skills', 'ac-w');
    installSkill(ctx(), { version: 2, installs: [] }, skill, { dest, home: 'linux', target: 'claude' });
    const names = readdirSync(dirname(dest));
    expect(names).toEqual(['ac-w']);
  });
  it('trava: o segundo acquire espera a liberação', async () => {
    const file = join(state, 'lock.json');
    const release = await acquireLock(file);
    let got = false;
    const p = acquireLock(file).then((r) => {
      got = true;
      r();
    });
    await new Promise((r) => setTimeout(r, 250));
    expect(got).toBe(false);
    release();
    await p;
    expect(got).toBe(true);
  });
  it('trava órfã (dono morto) é removida na hora', async () => {
    const file = join(state, 'lock.json');
    mkdirSync(state, { recursive: true });
    writeFileSync(`${file}.lock`, '2147480000'); // PID inexistente
    const t0 = Date.now();
    const release = await acquireLock(file);
    expect(Date.now() - t0).toBeLessThan(2000);
    release();
    expect(existsSync(`${file}.lock`)).toBe(false);
  });
  it('writeLock grava entradas válidas', () => {
    const file = join(state, 'lock.json');
    writeLock(file, { version: 2, installs: [] });
    expect(readLock(file).version).toBe(2);
  });
});

describe('frontmatter (nits)', () => {
  it('não fecha em "----" e aceita frontmatter vazio', () => {
    expect(parseFrontmatter('---\nname: a\n----\nb: c\n---\ncorpo')?.b).toBe('c');
    expect(parseFrontmatter('---\n---\ncorpo')).toEqual({});
  });
});

describe('validate (B6/B7/B10)', () => {
  it.skipIf(!SYMLINKS)('acusa symlink, UTF-16, description longa e aviso fora do lugar', () => {
    mkSkill('ac-v', 'x\n');
    const dir = join(repo, 'skills', 'dev', 'ac-v');
    symlinkSync(join(dir, 'SKILL.md'), join(dir, 'link.md'));
    writeFileSync(join(dir, 'u16.txt'), Buffer.from('﻿oi', 'utf16le'));
    const md = readFileSync(join(dir, 'SKILL.md'), 'utf8').replace('Skill de teste.', 'x'.repeat(1100)).replace(`${NOTICE}\n\n# ac-v`, `# ac-v\n\n${NOTICE}`);
    writeFileSync(join(dir, 'SKILL.md'), md);
    const issues = discoverSkills(repo)[0]!.issues.join('|');
    expect(issues).toMatch(/link simbólico/);
    expect(issues).toMatch(/UTF-16/);
    expect(issues).toMatch(/limite: 1024/);
    expect(issues).toMatch(/logo após o frontmatter/);
  });
});

describe('CLI de ponta a ponta (A2, M7, M13)', () => {
  it('install --scope project sem --project dá erro e não grava nada no repo', () => {
    mkSkill('ac-p', 'oi {{AC_FULL_NAME}}\n', ['AC_FULL_NAME']);
    const r = run(['install', 'ac-p', '--scope', 'project', '--no-prompt'], undefined, repo);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/--scope project exige --project/);
    expect(existsSync(join(repo, '.acs'))).toBe(false);
  });

  it('vars set --project grava no projeto, não no global; por stdin; só mostra nomes', () => {
    mkSkill('ac-x', 'oi\n');
    const proj = mkRepoDir('proj');
    const r = run(['vars', 'set', 'AC_FULL_NAME', '--project-dir', proj], 'Maria Falsa\n');
    expect(r.status).toBe(0);
    expect(r.stdout).not.toContain('Maria Falsa');
    expect(JSON.parse(readFileSync(join(proj, '.acs', 'vars.json'), 'utf8')).AC_FULL_NAME).toBe('Maria Falsa');
    expect(existsSync(join(state, 'vars.json'))).toBe(false);
  });

  it('vars set recusa valor com quebra de linha e conflito de escopo', () => {
    mkSkill('ac-x', 'oi\n');
    const proj = mkRepoDir('proj2');
    expect(run(['vars', 'set', 'AC_FULL_NAME', '--project-dir', proj], 'a\u0000b').status).not.toBe(0);
    const c = run(['vars', 'set', 'AC_FULL_NAME', '--project-dir', proj, '--scope', 'global'], 'x');
    expect(c.status).not.toBe(0);
    expect(c.stderr).toMatch(/conflita/);
  });

  it('install --project recusa a pasta do repo ac-skills e instala em outro projeto sem vazar valores', () => {
    mkSkill('ac-p', 'oi {{AC_FULL_NAME}}\n', ['AC_FULL_NAME']);
    expect(run(['install', 'ac-p', '--project', '--no-prompt'], undefined, repo).status).not.toBe(0);
    const proj = mkRepoDir('proj3');
    run(['vars', 'set', 'AC_FULL_NAME', '--project-dir', proj], 'Maria Falsa');
    const r = run(['install', 'ac-p', '--project-dir', proj, '--no-prompt', '-t', 'claude']);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout + r.stderr).not.toContain('Maria Falsa');
    expect(readFileSync(join(proj, '.claude', 'skills', 'ac-p', 'SKILL.md'), 'utf8')).toContain('oi Maria Falsa');
    expect(git(proj, 'status', '--porcelain', '-uall')).not.toContain('SKILL.md');
  });

  it('remove --stale tira do lock o projeto que sumiu', () => {
    mkSkill('ac-s', 'oi\n');
    const proj = mkRepoDir('proj4');
    expect(run(['install', 'ac-s', '--project-dir', proj, '--no-prompt', '-t', 'claude']).status).toBe(0);
    rmSync(proj, { recursive: true, force: true });
    const r = run(['remove', '--stale']);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/ac-s/);
    expect(readLock(join(state, 'lock.json')).installs).toEqual([]);
  });
});

describe('skills reais do repo', () => {
  it('as duas cópias de tm-buy.js do ticket-buyer são idênticas', () => {
    const base = resolve(HERE, '..', '..', 'skills', 'leisure', 'ac-ticket-buyer');
    expect(readFileSync(join(base, 'scripts', 'tm-buy.js'))).toEqual(readFileSync(join(base, 'extension', 'tm-buy.js')));
  });
  it('todas as skills do repo validam', () => {
    const real = resolve(HERE, '..', '..');
    expect(discoverSkills(real).flatMap((s) => s.issues.map((i) => `${s.name}: ${i}`))).toEqual([]);
  });
});
