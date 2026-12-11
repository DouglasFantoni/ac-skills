import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Ctx, installSkill, stateOf, updateInstalled } from './core.js';
import { MARKER_FILE } from './hash.js';
import { readLock, writeLock } from './lock.js';
import { readManifest } from './manifest.js';
import { fillMissing } from './prompt.js';
import { assertProjectRoot, resolveProjectRoot } from './project.js';
import { discoverSkills } from './skills.js';
import { parseTargets, targetDir } from './targets.js';
import type { Lock } from './types.js';
import { loadVars, resolveVars, setVar, unsetVar } from './vars.js';
import { declaredNames, missingFor, varsReport, varsTemplate } from './varscmd.js';

const NOTICE = '> **Fonte da verdade:** teste.';
const skillMd = (name: string, vis = 'private', extra = '') =>
  `---\nname: ${name}\ndescription: Skill de teste.\nmetadata:\n  category: dev\n  visibility: ${vis}\n  version: 0.1.0\n---\n\n${NOTICE}\n\n# ${name}\n${extra}`;

let tmp: string;
let repo: string;
let state: string;
const saved: Record<string, string | undefined> = {};

function mkSkill(name: string, opts: { body?: string; manifest?: unknown; vis?: string } = {}): string {
  const dir = join(repo, 'skills', 'dev', name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), skillMd(name, opts.vis ?? 'private', opts.body ?? ''));
  if (opts.manifest !== undefined) writeFileSync(join(dir, 'acs.json'), typeof opts.manifest === 'string' ? opts.manifest : JSON.stringify(opts.manifest));
  return dir;
}
const decl = (...names: string[]) => ({ variables: Object.fromEntries(names.map((n) => [n, { description: `desc ${n}`, example: 'exemplo-falso' }])) });
const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'acs-feat-'));
  repo = join(tmp, 'repo');
  state = join(tmp, 'state');
  mkdirSync(repo, { recursive: true });
  for (const k of ['AC_SKILLS_STATE', 'AC_FULL_NAME', 'AC_OTHER', 'AC_SECRET_X', 'AC_SKILLS_REPO']) {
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

describe('manifesto acs.json', () => {
  it('aceita variables e env válidos', () => {
    const dir = mkSkill('ac-a', { manifest: { variables: { AC_FULL_NAME: { description: 'Nome', example: 'Maria Exemplo' } }, env: { GITHUB_TOKEN: { description: 'token lido em runtime' } } } });
    const m = readManifest(dir);
    expect(m.issues).toEqual([]);
    expect(m.variables.AC_FULL_NAME?.example).toBe('Maria Exemplo');
    expect(m.env.GITHUB_TOKEN?.description).toMatch(/runtime/);
  });

  it('aponta erros: segredo em variables, env com AC_, campo desconhecido (required), sem description, JSON ruim', () => {
    const dir = mkSkill('ac-b', {
      manifest: {
        variables: { AC_SECRET_X: { description: 'x' }, AC_OK: { required: true }, ruim: { description: 'x' } },
        env: { AC_FOO: { description: 'x' } },
        extra: 1,
      },
    });
    const text = readManifest(dir).issues.join('|');
    expect(text).toMatch(/segredo "AC_SECRET_X"/);
    expect(text).toMatch(/campo desconhecido "required"/);
    expect(text).toMatch(/AC_OK precisa de "description"|variables\.AC_OK precisa/);
    expect(text).toMatch(/fora do padrão/);
    expect(text).toMatch(/não pode começar com AC_/);
    expect(text).toMatch(/chave desconhecida "extra"/);
    expect(readManifest(mkSkill('ac-c', { manifest: '{ nao json' })).issues[0]).toMatch(/JSON inválido/);
  });
});

describe('validate: declaração x uso', () => {
  it('usada e não declarada = erro; declarada e não usada = aviso; segredo como placeholder = erro', () => {
    mkSkill('ac-uso', { body: 'a {{AC_FULL_NAME}} b {{AC_SECRET_TOKEN}}\n', manifest: decl('AC_NAO_USADA') });
    const s = discoverSkills(repo).find((x) => x.name === 'ac-uso')!;
    expect(s.issues.join('|')).toMatch(/AC_FULL_NAME usada mas não declarada/);
    expect(s.issues.join('|')).toMatch(/placeholder de segredo \(AC_SECRET_TOKEN\)/);
    expect(s.warnings.join('|')).toMatch(/AC_NAO_USADA declarada/);
  });

  it('placeholder escapado não conta como uso', () => {
    mkSkill('ac-doc', { body: 'texto \\{{AC_QUALQUER}}\n' });
    const s = discoverSkills(repo).find((x) => x.name === 'ac-doc')!;
    expect(s.issues).toEqual([]);
    expect(s.usesVariables).toBe(false);
  });
});

describe('camadas de valores', () => {
  it('precedência projeto > ambiente > global; origem correta; ambiente só com nomes declarados', () => {
    const proj = join(tmp, 'proj');
    mkdirSync(proj);
    setVar('AC_FULL_NAME', 'Global Nome', { scope: 'global' });
    setVar('AC_OTHER', 'Global Outro', { scope: 'global' });
    setVar('AC_FULL_NAME', 'Projeto Nome', { scope: 'project', projectRoot: proj });
    const env = { AC_OTHER: 'Env Outro', AC_NAO_DECLARADA: 'x', AC_SECRET_X: 'segredo', AC_SKILLS_REPO: '/x' } as NodeJS.ProcessEnv;
    const r = resolveVars({ projectRoot: proj, declared: new Set(['AC_FULL_NAME', 'AC_OTHER']), env });
    expect(r.values).toEqual({ AC_FULL_NAME: 'Projeto Nome', AC_OTHER: 'Env Outro' });
    expect(r.source).toEqual({ AC_FULL_NAME: 'project', AC_OTHER: 'env' });
    expect(resolveVars({ declared: new Set(['AC_FULL_NAME']), env }).values.AC_FULL_NAME).toBe('Global Nome');
  });

  it('.acs/vars.json nasce com .gitignore que ignora tudo', () => {
    const proj = join(tmp, 'proj');
    mkdirSync(proj);
    setVar('AC_FULL_NAME', 'Maria Exemplo', { scope: 'project', projectRoot: proj });
    expect(readFileSync(join(proj, '.acs', '.gitignore'), 'utf8').trim()).toBe('*');
    expect(loadVars(join(proj, '.acs', 'vars.json')).AC_FULL_NAME).toBe('Maria Exemplo');
  });
});

describe('vars set / unset', () => {
  it('conflito sem --force não revela valores; --force atualiza; segredo, nome ruim, vazio e longo são recusados', () => {
    expect(setVar('AC_FULL_NAME', 'Valor Um', { scope: 'global' })).toBe('created');
    expect(setVar('AC_FULL_NAME', 'Valor Um', { scope: 'global' })).toBe('unchanged');
    let msg = '';
    try {
      setVar('AC_FULL_NAME', 'Valor Dois', { scope: 'global' });
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).toMatch(/--force/);
    expect(msg).not.toMatch(/Valor (Um|Dois)/);
    expect(setVar('AC_FULL_NAME', 'Valor Dois', { scope: 'global', force: true })).toBe('updated');
    expect(() => setVar('AC_SECRET_X', 'x', { scope: 'global' })).toThrow(/segredos/);
    expect(() => setVar('AC_SKILLS_REPO', 'x', { scope: 'global' })).toThrow(/reservado/);
    expect(() => setVar('nome', 'x', { scope: 'global' })).toThrow(/inválido/);
    expect(() => setVar('AC_FULL_NAME', '', { scope: 'global' })).toThrow(/vazio/);
    expect(() => setVar('AC_FULL_NAME', 'x'.repeat(5000), { scope: 'global', force: true })).toThrow(/longo/);
    expect(() => setVar('AC_FULL_NAME', 'Jo\uFFFDo', { scope: 'global', force: true })).toThrow(/encoding/);
    expect(unsetVar('AC_FULL_NAME', { scope: 'global' })).toBe(true);
    expect(unsetVar('AC_FULL_NAME', { scope: 'global' })).toBe(false);
  });

  it('vars.json corrompido: o erro não cita trecho do conteúdo', () => {
    mkdirSync(state, { recursive: true });
    writeFileSync(join(state, 'vars.json'), '{"AC_FULL_NAME": Maria Exemplo}');
    let msg = '';
    try {
      loadVars();
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).toMatch(/inválido/);
    expect(msg).not.toMatch(/Maria|Exemplo/);
  });
});

describe('relatórios (nunca valores)', () => {
  it('report, template e faltantes não contêm nenhum valor real', () => {
    mkSkill('ac-r', { body: '{{AC_FULL_NAME}} {{AC_OTHER}}\n', manifest: { ...decl('AC_FULL_NAME', 'AC_OTHER'), env: { GITHUB_TOKEN: { description: 'tok' } } } });
    setVar('AC_FULL_NAME', 'Maria Exemplo Real', { scope: 'global' });
    const skills = discoverSkills(repo);
    const res = resolveVars({ declared: declaredNames(skills), env: {} });
    const report = varsReport(skills, res, {});
    expect(report.vars.find((v) => v.name === 'AC_FULL_NAME')).toMatchObject({ status: 'defined', source: 'global' });
    expect(report.vars.find((v) => v.name === 'AC_OTHER')?.status).toBe('missing');
    expect(report.env[0]).toMatchObject({ name: 'GITHUB_TOKEN', present: false });
    const dump = JSON.stringify([report, varsTemplate(skills), missingFor(skills, res.values)]);
    expect(dump).not.toContain('Maria Exemplo Real');
    expect(missingFor(skills, res.values).map((m) => m.name)).toEqual(['AC_OTHER']);
    expect(varsTemplate(skills)['ac-r']?.variables.AC_FULL_NAME?.value).toBe('');
  });
});

describe('--project', () => {
  const ctxFor = (): Ctx => ({
    repoRoot: repo,
    force: false,
    dryRun: false,
    git: { commit: 'abc1234', dirty: false },
    vars: {},
    varsFor: (root) => resolveVars({ projectRoot: root, declared: new Set(['AC_FULL_NAME']), env: {} }).values,
  });
  const mkProject = (name: string): string => {
    const p = join(tmp, name);
    mkdirSync(p, { recursive: true });
    git(p, 'init', '-q');
    git(p, 'config', 'user.name', 'Teste Fake');
    git(p, 'config', 'user.email', 'fake@example.com');
    return p;
  };
  const dest = (root: string, name: string) => join(targetDir(root, 'claude'), name);
  const d = (root: string, name: string) => ({ dest: dest(root, name), home: 'project' as const, target: 'claude' as const, scope: 'project' as const, projectRoot: root });

  it('instala no projeto, ignora no git, marcador sem caminho absoluto e hash fora do .gitignore', () => {
    mkSkill('ac-p', { body: 'oi {{AC_FULL_NAME}}\n', manifest: decl('AC_FULL_NAME') });
    const proj = mkProject('projA');
    setVar('AC_FULL_NAME', 'Maria Exemplo', { scope: 'project', projectRoot: proj });
    const lock: Lock = { version: 2, installs: [] };
    const skill = discoverSkills(repo)[0]!;
    const c = ctxFor();
    expect(installSkill(c, lock, skill, d(proj, 'ac-p')).status).toBe('installed');
    expect(readFileSync(join(dest(proj, 'ac-p'), 'SKILL.md'), 'utf8')).toContain('oi Maria Exemplo');
    expect(readFileSync(join(dest(proj, 'ac-p'), '.gitignore'), 'utf8').trim()).toBe('*');
    const marker = JSON.parse(readFileSync(join(dest(proj, 'ac-p'), MARKER_FILE), 'utf8'));
    expect(marker.repo).toBeUndefined();
    expect(lock.installs[0]).toMatchObject({ scope: 'project', projectRoot: proj });
    expect(stateOf(lock, skill, dest(proj, 'ac-p'), c.varsFor!(proj))).toBe('ok');
    // o git não vê a pasta da skill
    expect(git(proj, 'status', '--porcelain', '--', targetDir(proj, 'claude'))).toBe('');
  });

  it('recusa quando já há arquivo versionado no destino', () => {
    mkSkill('ac-v', { body: 'oi {{AC_FULL_NAME}}\n', manifest: decl('AC_FULL_NAME') });
    const proj = mkProject('projB');
    setVar('AC_FULL_NAME', 'Maria Exemplo', { scope: 'project', projectRoot: proj });
    mkdirSync(dest(proj, 'ac-v'), { recursive: true });
    writeFileSync(join(dest(proj, 'ac-v'), 'SKILL.md'), 'antigo\n');
    git(proj, 'add', '-f', '.claude');
    git(proj, 'commit', '-qm', 'x');
    const r = installSkill(ctxFor(), { version: 2, installs: [] }, discoverSkills(repo)[0]!, d(proj, 'ac-v'));
    expect(r.status).toBe('error');
    expect(r.message).toMatch(/versionado/);
    expect(readFileSync(join(dest(proj, 'ac-v'), 'SKILL.md'), 'utf8')).toBe('antigo\n');
  });

  it('valores resolvidos por entrada: update de outro contexto não mistura projetos', () => {
    mkSkill('ac-m', { body: 'nome={{AC_FULL_NAME}}\n', manifest: decl('AC_FULL_NAME') });
    const a = mkProject('projA2');
    const b = mkProject('projB2');
    setVar('AC_FULL_NAME', 'Nome A', { scope: 'project', projectRoot: a });
    setVar('AC_FULL_NAME', 'Nome B', { scope: 'project', projectRoot: b });
    const lock: Lock = { version: 2, installs: [] };
    const skill = discoverSkills(repo)[0]!;
    const c = ctxFor();
    installSkill(c, lock, skill, d(a, 'ac-m'));
    installSkill(c, lock, skill, d(b, 'ac-m'));
    // update disparado "de fora" (ctx.vars vazio): cada entrada usa as próprias camadas
    const out = updateInstalled(c, lock, discoverSkills(repo), { scope: 'project' });
    expect(out.map((r) => r.status)).toEqual(['up-to-date', 'up-to-date']);
    expect(readFileSync(join(dest(a, 'ac-m'), 'SKILL.md'), 'utf8')).toContain('nome=Nome A');
    expect(readFileSync(join(dest(b, 'ac-m'), 'SKILL.md'), 'utf8')).toContain('nome=Nome B');
    // filtro por projeto
    expect(updateInstalled(c, lock, discoverSkills(repo), { scope: 'project', projectRoot: a })).toHaveLength(1);
    expect(updateInstalled(c, lock, discoverSkills(repo), { scope: 'global', projectRoot: null })).toHaveLength(0);
  });

  it('skill sem variáveis e pública não ganha .gitignore (pode ser commitada)', () => {
    mkSkill('ac-pub', { vis: 'public', body: 'sem variaveis\n' });
    const proj = mkProject('projC');
    installSkill(ctxFor(), { version: 2, installs: [] }, discoverSkills(repo)[0]!, d(proj, 'ac-pub'));
    expect(existsSync(join(dest(proj, 'ac-pub'), '.gitignore'))).toBe(false);
    expect(git(proj, 'status', '--porcelain', '-uall')).toMatch(/ac-pub\/SKILL\.md/);
  });

  it('guardas da raiz do projeto: home, repo ac-skills e pasta dentro dele', () => {
    const fakeHome = join(tmp, 'homedir');
    const proj = join(tmp, 'proj');
    mkdirSync(fakeHome);
    mkdirSync(proj);
    mkdirSync(join(repo, 'skills'), { recursive: true });
    expect(() => assertProjectRoot(resolveProjectRoot(fakeHome), { homes: [fakeHome], repoRoot: repo })).toThrow(/home/);
    expect(() => assertProjectRoot(resolveProjectRoot(repo), { homes: [fakeHome], repoRoot: repo })).toThrow(/ac-skills/);
    expect(() => assertProjectRoot(resolveProjectRoot(join(repo, 'skills')), { homes: [fakeHome], repoRoot: repo })).toThrow(/ac-skills/);
    expect(() => assertProjectRoot(resolveProjectRoot(proj), { homes: [fakeHome], repoRoot: repo })).not.toThrow();
  });

  it('resolveProjectRoot usa a raiz do repositório git do diretório atual', () => {
    const proj = mkProject('projD');
    mkdirSync(join(proj, 'sub', 'dir'), { recursive: true });
    // no Windows o tmp pode vir em nome curto (RUNNER~1): compara pelo caminho real
    const real = (p: string) => realpathSync.native(p);
    expect(real(resolveProjectRoot(undefined, join(proj, 'sub', 'dir')))).toBe(real(resolveProjectRoot(proj)));
  });
});

describe('lockfile v2', () => {
  it('lê v1 (entradas viram global), faz backup lock.v1.json ao gravar e regrava como v2', () => {
    mkdirSync(state, { recursive: true });
    const file = join(state, 'lock.json');
    const entry = { skill: 'ac-x', target: 'claude', home: 'native', dir: '/x/ac-x', version: '0.1.0', hash: 'h', commit: null, dirty: false, installedAt: 't' };
    writeFileSync(file, JSON.stringify({ version: 1, installs: [entry] }));
    const lock = readLock(file);
    expect(lock.version).toBe(2);
    expect(lock.installs[0]).toMatchObject({ scope: 'global', projectRoot: null });
    writeLock(file, lock);
    expect(JSON.parse(readFileSync(file, 'utf8')).version).toBe(2);
    expect(JSON.parse(readFileSync(join(state, 'lock.v1.json'), 'utf8')).version).toBe(1);
  });

  it('versão desconhecida falha com mensagem clara', () => {
    mkdirSync(state, { recursive: true });
    const file = join(state, 'lock.json');
    writeFileSync(file, JSON.stringify({ version: 9, installs: [] }));
    expect(() => readLock(file)).toThrow(/mais nova/);
  });
});

describe('preenchimento interativo', () => {
  it('pergunta só o que falta, grava o que foi respondido e devolve o que ficou sem valor', async () => {
    const saved: Record<string, string> = {};
    const asked: string[] = [];
    const still = await fillMissing(
      [
        { name: 'AC_A', description: 'a', example: '' },
        { name: 'AC_B', description: 'b', example: '' },
      ],
      async (q) => {
        asked.push(q.name);
        return q.name === 'AC_A' ? '  valor a  ' : '';
      },
      (n, v) => {
        saved[n] = v;
      },
    );
    expect(asked).toEqual(['AC_A', 'AC_B']);
    expect(saved).toEqual({ AC_A: 'valor a' });
    expect(still).toEqual(['AC_B']);
  });
});

describe('alvos', () => {
  it('Codex usa .agents/skills (local documentado), no usuário e no projeto', () => {
    expect(targetDir('/h', 'codex')).toBe(join('/h', '.agents', 'skills'));
    expect(targetDir('/h', 'claude')).toBe(join('/h', '.claude', 'skills'));
    expect(parseTargets(undefined)).toEqual(['claude', 'codex']);
  });
});
