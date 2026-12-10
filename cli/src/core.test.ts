import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Ctx, installSkill, removeInstalled, stateOf, updateInstalled } from './core.js';
import { MARKER_FILE } from './hash.js';
import { discoverSkills } from './skills.js';
import { resolveHomes } from './env.js';
import { parseTargets, targetDir } from './targets.js';
import type { Lock } from './types.js';

const NOTICE = '> **Fonte da verdade:** teste.';
const skillMd = (name: string, category: string, extra = '') =>
  `---\nname: ${name}\ndescription: Skill de teste.\nmetadata:\n  category: ${category}\n  visibility: private\n  version: 0.1.0\n---\n\n${NOTICE}\n\n# ${name}\n${extra}`;

let tmp: string;
let repo: string;
let home: string;
let ctx: Ctx;
let lock: Lock;

function writeSkill(category: string, name: string, extra = ''): string {
  const dir = join(repo, 'skills', category, name);
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), skillMd(name, category, extra));
  writeFileSync(join(dir, 'scripts', 'run.sh'), 'echo ok\n');
  return dir;
}

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'acs-'));
  repo = join(tmp, 'repo');
  home = join(tmp, 'home');
  mkdirSync(home, { recursive: true });
  writeSkill('dev', 'ac-foo');
  ctx = { repoRoot: repo, force: false, dryRun: false, git: { commit: 'abc1234', dirty: false }, vars: {} };
  lock = { version: 2, installs: [] };
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

const dest = (name: string) => join(targetDir(home, 'claude'), name);
const d = (name: string) => ({ dest: dest(name), home: 'native' as const, target: 'claude' as const });

describe('discoverSkills', () => {
  it('aceita skill válida', () => {
    const [s] = discoverSkills(repo);
    expect(s?.issues).toEqual([]);
    expect(s?.version).toBe('0.1.0');
  });

  it('aponta prefixo, categoria errada e falta do aviso', () => {
    const dir = join(repo, 'skills', 'dev', 'sem-prefixo');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), '---\nname: sem-prefixo\ndescription: x\nmetadata:\n  category: home\n  visibility: private\n  version: 0.1.0\n---\n\n# x\n');
    const bad = discoverSkills(repo).find((s) => s.name === 'sem-prefixo');
    expect(bad?.issues.join('|')).toMatch(/prefixo ac-/);
    expect(bad?.issues.join('|')).toMatch(/metadata.category/);
    expect(bad?.issues.join('|')).toMatch(/Fonte da verdade/);
  });

  it('detecta nome duplicado entre categorias', () => {
    writeSkill('home', 'ac-foo');
    expect(discoverSkills(repo).every((s) => s.issues.some((i) => i.includes('duplicado')))).toBe(true);
  });
});

describe('install / update / remove', () => {
  it('instala copiando a pasta inteira e grava marcador e lock', () => {
    const [skill] = discoverSkills(repo);
    const r = installSkill(ctx, lock, skill!, d('ac-foo'));
    expect(r.status).toBe('installed');
    expect(readFileSync(join(dest('ac-foo'), 'scripts', 'run.sh'), 'utf8')).toBe('echo ok\n');
    expect(JSON.parse(readFileSync(join(dest('ac-foo'), MARKER_FILE), 'utf8')).managedBy).toBe('ac-skills');
    expect(lock.installs).toHaveLength(1);
    expect(stateOf(lock, skill!, dest('ac-foo'), ctx.vars)).toBe('ok');
  });

  it('é idempotente', () => {
    const [skill] = discoverSkills(repo);
    installSkill(ctx, lock, skill!, d('ac-foo'));
    expect(installSkill(ctx, lock, skill!, d('ac-foo')).status).toBe('up-to-date');
  });

  it('update propaga mudança feita no repo', () => {
    const [skill] = discoverSkills(repo);
    installSkill(ctx, lock, skill!, d('ac-foo'));
    writeFileSync(join(skill!.dir, 'scripts', 'run.sh'), 'echo novo\n');
    expect(stateOf(lock, skill!, dest('ac-foo'), ctx.vars)).toBe('outdated');
    const [r] = updateInstalled(ctx, lock, discoverSkills(repo));
    expect(r?.status).toBe('updated');
    expect(readFileSync(join(dest('ac-foo'), 'scripts', 'run.sh'), 'utf8')).toBe('echo novo\n');
  });

  it('não sobrescreve cópia editada no agente sem --force', () => {
    const [skill] = discoverSkills(repo);
    installSkill(ctx, lock, skill!, d('ac-foo'));
    writeFileSync(join(dest('ac-foo'), 'SKILL.md'), 'editado direto no agente');
    expect(stateOf(lock, skill!, dest('ac-foo'), ctx.vars)).toBe('modified');
    const [r] = updateInstalled(ctx, lock, discoverSkills(repo));
    expect(r?.status).toBe('skipped');
    expect(r?.message).toMatch(/fonte da verdade/i);
    const [forced] = updateInstalled({ ...ctx, force: true }, lock, discoverSkills(repo));
    expect(forced?.status).toBe('updated');
    expect(readFileSync(join(dest('ac-foo'), 'SKILL.md'), 'utf8')).toContain('Fonte da verdade');
  });

  it('recusa pasta existente não gerenciada', () => {
    mkdirSync(dest('ac-foo'), { recursive: true });
    writeFileSync(join(dest('ac-foo'), 'SKILL.md'), 'de outra origem');
    const [skill] = discoverSkills(repo);
    expect(installSkill(ctx, lock, skill!, d('ac-foo')).status).toBe('skipped');
    expect(installSkill({ ...ctx, force: true }, lock, skill!, d('ac-foo')).status).toBe('updated');
  });

  it('dry-run não escreve nada', () => {
    const [skill] = discoverSkills(repo);
    installSkill({ ...ctx, dryRun: true }, lock, skill!, d('ac-foo'));
    expect(existsSync(dest('ac-foo'))).toBe(false);
    expect(lock.installs).toHaveLength(0);
  });

  it('update com skill removida do repo: avisa e, com --prune, remove', () => {
    const [skill] = discoverSkills(repo);
    installSkill(ctx, lock, skill!, d('ac-foo'));
    rmSync(skill!.dir, { recursive: true });
    expect(updateInstalled(ctx, lock, discoverSkills(repo))[0]?.status).toBe('skipped');
    expect(updateInstalled(ctx, lock, discoverSkills(repo), { prune: true })[0]?.status).toBe('removed');
    expect(existsSync(dest('ac-foo'))).toBe(false);
  });

  it('remove apaga e tira do lock', () => {
    const [skill] = discoverSkills(repo);
    installSkill(ctx, lock, skill!, d('ac-foo'));
    const entry = lock.installs[0]!;
    expect(removeInstalled(ctx, lock, entry).status).toBe('removed');
    expect(existsSync(dest('ac-foo'))).toBe(false);
    expect(lock.installs).toHaveLength(0);
  });

  it('recusa instalar skill inválida', () => {
    const dir = join(repo, 'skills', 'dev', 'ac-ruim');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), '# sem frontmatter');
    const bad = discoverSkills(repo).find((s) => s.name === 'ac-ruim')!;
    expect(installSkill(ctx, lock, bad, d('ac-ruim')).status).toBe('error');
  });
});

describe('variáveis {{AC_*}}', () => {
  const put = (rel: string, text: string): void => {
    const dir = join(repo, 'skills', 'dev', 'ac-foo');
    const f = join(dir, rel);
    mkdirSync(join(f, '..'), { recursive: true });
    writeFileSync(f, text);
    // declara em acs.json o que o texto usa como placeholder (barras em número par = placeholder de verdade)
    const mf = join(dir, 'acs.json');
    const cur = existsSync(mf) ? JSON.parse(readFileSync(mf, 'utf8')) : { variables: {} };
    for (const m of text.matchAll(/(\\*)\{\{(AC_[A-Z0-9_]+)\}\}/g)) {
      if ((m[1] ?? '').length % 2 === 0 && !(m[2] as string).startsWith('AC_SECRET_')) cur.variables[m[2] as string] = { description: 'teste', example: 'x' };
    }
    writeFileSync(mf, JSON.stringify(cur));
  };
  const skill = () => discoverSkills(repo)[0]!;

  it('o repo guarda o placeholder e a cópia instalada recebe o valor', () => {
    put('scripts/run.sh', 'echo {{AC_FULL_NAME}} {{AC_FULL_NAME}}\n');
    const c = { ...ctx, vars: { AC_FULL_NAME: 'Fulano de Tal' } };
    expect(installSkill(c, lock, skill(), d('ac-foo')).status).toBe('installed');
    expect(readFileSync(join(dest('ac-foo'), 'scripts', 'run.sh'), 'utf8')).toBe('echo Fulano de Tal Fulano de Tal\n');
    expect(readFileSync(join(skill().dir, 'scripts', 'run.sh'), 'utf8')).toContain('{{AC_FULL_NAME}}');
    expect(stateOf(lock, skill(), dest('ac-foo'), c.vars)).toBe('ok');
  });

  it('mudar o valor da variável deixa a cópia outdated e o update re-renderiza', () => {
    put('scripts/run.sh', 'echo {{AC_FULL_NAME}}\n');
    const c = { ...ctx, vars: { AC_FULL_NAME: 'A' } };
    installSkill(c, lock, skill(), d('ac-foo'));
    const c2 = { ...ctx, vars: { AC_FULL_NAME: 'B' } };
    expect(stateOf(lock, skill(), dest('ac-foo'), c2.vars)).toBe('outdated');
    expect(updateInstalled(c2, lock, discoverSkills(repo))[0]?.status).toBe('updated');
    expect(readFileSync(join(dest('ac-foo'), 'scripts', 'run.sh'), 'utf8')).toBe('echo B\n');
  });

  it('variável sem valor bloqueia a instalação e lista só os nomes', () => {
    put('scripts/run.sh', 'echo {{AC_EMAIL}}\n');
    const r = installSkill(ctx, lock, skill(), d('ac-foo'));
    expect(r.status).toBe('error');
    expect(r.message).toContain('AC_EMAIL');
    expect(existsSync(dest('ac-foo'))).toBe(false);
  });

  it('segredo como placeholder nunca é renderizado (bloqueia)', () => {
    put('scripts/run.sh', 'TOKEN={{AC_SECRET_GITHUB_TOKEN}}\n');
    const r = installSkill({ ...ctx, vars: { AC_SECRET_GITHUB_TOKEN: 'x' } }, lock, skill(), d('ac-foo'));
    expect(r.status).toBe('error');
    expect(r.message).toMatch(/segredo/);
  });

  it('\\{{AC_X}} é texto literal (documentação) e não exige valor', () => {
    put('references/doc.md', 'Use \\{{AC_NOME}} no texto.\n');
    expect(installSkill(ctx, lock, skill(), d('ac-foo')).status).toBe('installed');
    expect(readFileSync(join(dest('ac-foo'), 'references', 'doc.md'), 'utf8')).toBe('Use {{AC_NOME}} no texto.\n');
  });

  it('barras antes do placeholder contam em pares (caminho Windows)', () => {
    put('references/doc.md', 'a C:\\Users\\\\{{AC_U}}\\x b \\\\\\{{AC_U}} c\n');
    expect(installSkill({ ...ctx, vars: { AC_U: 'u' } }, lock, skill(), d('ac-foo')).status).toBe('installed');
    expect(readFileSync(join(dest('ac-foo'), 'references', 'doc.md'), 'utf8')).toBe('a C:\\Users\\u\\x b \\{{AC_U}} c\n');
  });

  it('drift continua detectado sobre o conteúdo renderizado', () => {
    put('scripts/run.sh', 'echo {{AC_FULL_NAME}}\n');
    const c = { ...ctx, vars: { AC_FULL_NAME: 'A' } };
    installSkill(c, lock, skill(), d('ac-foo'));
    writeFileSync(join(dest('ac-foo'), 'scripts', 'run.sh'), 'editado\n');
    expect(updateInstalled(c, lock, discoverSkills(repo))[0]?.status).toBe('skipped');
  });
});

describe('ambiente', () => {
  it('WSL: auto = só Linux; both inclui o home do Windows', () => {
    const deps = { runtime: 'wsl' as const, nativeHome: '/home/u', windowsHome: () => '/mnt/c/Users/U' };
    expect(resolveHomes('auto', deps).map((h) => h.label)).toEqual(['linux']);
    expect(resolveHomes('both', deps).map((h) => h.path)).toEqual(['/home/u', '/mnt/c/Users/U']);
    expect(resolveHomes('windows', deps)[0]?.path).toBe('/mnt/c/Users/U');
  });

  it('WSL sem interop dá erro claro', () => {
    const deps = { runtime: 'wsl' as const, nativeHome: '/home/u', windowsHome: () => null };
    expect(() => resolveHomes('both', deps)).toThrow(/home do Windows/);
  });

  it('targets: padrão claude+codex; all inclui cursor; inválido falha', () => {
    expect(parseTargets(undefined)).toEqual(['claude', 'codex']);
    expect(parseTargets('all')).toContain('cursor');
    expect(() => parseTargets('foo')).toThrow();
  });
});
