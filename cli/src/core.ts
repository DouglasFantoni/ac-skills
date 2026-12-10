import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { MARKER_FILE, hashDir, hashEntries } from './hash.js';
import { buildSkillFiles } from './render.js';
import type { Vars } from './vars.js';
import { gitWorktreeOf, isInside, realPathLoose, trackedFiles } from './project.js';
import { dropEntry, findEntry, isLegacyCodex, upsertEntry } from './lock.js';
import type { GitInfo } from './git.js';
import type { HomeLabel, Lock, LockEntry, Result, Scope, Skill, TargetId } from './types.js';

export interface Ctx {
  repoRoot: string;
  force: boolean;
  dryRun: boolean;
  git: GitInfo;
  /** Valores para a instalação corrente. */
  vars: Vars;
  /** Resolve os valores por raiz de projeto (cada instalação por projeto tem as suas camadas). */
  varsFor?: (projectRoot: string | null) => Vars;
}

const varsOf = (ctx: Ctx, projectRoot: string | null | undefined): Vars => (ctx.varsFor ? ctx.varsFor(projectRoot ?? null) : ctx.vars);

export interface Dest {
  dest: string;
  home: HomeLabel;
  target: TargetId;
  scope?: Scope;
  projectRoot?: string | null;
}

export type InstallState = 'ok' | 'outdated' | 'modified' | 'unmanaged' | 'absent' | 'unresolved';

const DRIFT_HINT =
  'modificada direto no agente. A fonte da verdade é o repo: leve a alteração para lá, commite e rode "acs update --force"';

const sleep = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

/** rename com retry em EPERM/EBUSY/EACCES (antivírus, indexador, arquivo aberto em /mnt/c). */
function renameRetry(from: string, to: string): void {
  for (let i = 0; ; i++) {
    try {
      renameSync(from, to);
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (i >= 6 || !['EPERM', 'EBUSY', 'EACCES'].includes(code ?? '')) throw e;
      sleep(100 * 2 ** i);
    }
  }
}

/**
 * Grava a skill sem janela em que ela some: monta em pasta oculta (".acs-staging-*", que os agentes não
 * carregam), troca por rename e só então apaga a antiga. Se a troca falhar, restaura a antiga.
 */
function writeSkill(files: Map<string, Buffer>, dest: string, opts: { gitignore?: boolean; modes?: Map<string, number> } = {}): void {
  const parent = dirname(dest);
  mkdirSync(parent, { recursive: true });
  const tmp = join(parent, `.acs-staging-${process.pid}`);
  const old = join(parent, `.acs-old-${process.pid}`);
  rmSync(tmp, { recursive: true, force: true });
  rmSync(old, { recursive: true, force: true });
  try {
    for (const [rel, buf] of files) {
      const p = join(tmp, rel);
      mkdirSync(dirname(p), { recursive: true });
      const mode = opts.modes?.get(rel);
      writeFileSync(p, buf, mode ? { mode } : undefined);
    }
    if (opts.gitignore) writeFileSync(join(tmp, '.gitignore'), '*\n');
    const had = existsSync(dest);
    if (had) renameRetry(dest, old);
    try {
      renameRetry(tmp, dest);
    } catch (e) {
      if (had) renameRetry(old, dest);
      throw e;
    }
    rmSync(old, { recursive: true, force: true });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Modo de cada arquivo: o da origem; com dados pessoais, só o dono lê (0600/0700). */
function modesFor(skill: Skill, files: Map<string, Buffer>): Map<string, number> {
  const out = new Map<string, number>();
  for (const rel of files.keys()) {
    let src = 0o644;
    try {
      src = statSync(join(skill.dir, rel)).mode & 0o777;
    } catch {
      /* arquivo gerado */
    }
    out.set(rel, skill.usesVariables ? (src & 0o100 ? 0o700 : 0o600) : src || 0o644);
  }
  return out;
}

/** Conteúdo final da skill para este usuário, ou o motivo de não poder instalar. */
function renderOrError(skill: Skill, vars: Vars): { files: Map<string, Buffer>; hash: string } | { error: string } {
  const built = buildSkillFiles(skill.dir, vars);
  if (built.secrets.length) {
    return { error: `a skill usa segredo como placeholder (${built.secrets.join(', ')}); troque por leitura de variável de ambiente em runtime` };
  }
  if (built.missing.length) {
    return { error: `variáveis sem valor: ${built.missing.join(', ')} (defina em vars.json ou no ambiente; veja "acs vars")` };
  }
  return { files: built.files, hash: hashEntries(built.files) };
}

function writeMarker(dest: string, skill: Skill, ctx: Ctx, project = false): void {
  const marker = {
    managedBy: 'ac-skills',
    skill: skill.name,
    version: skill.version,
    commit: ctx.git.commit,
    // em projeto o marcador pode ser visto por terceiros: sem caminho absoluto da máquina
    ...(project ? {} : { repo: ctx.repoRoot }),
    note: 'Fonte da verdade: o repositório ac-skills. Não edite esta cópia: altere no repo, commite e rode "acs update".',
  };
  writeFileSync(`${dest}/${MARKER_FILE}`, `${JSON.stringify(marker, null, 2)}\n`);
}

function makeEntry(skill: Skill, d: Dest, hash: string, ctx: Ctx): LockEntry {
  return {
    skill: skill.name,
    target: d.target,
    home: d.home,
    dir: d.dest,
    version: skill.version,
    hash,
    commit: ctx.git.commit,
    dirty: ctx.git.dirty,
    installedAt: new Date().toISOString(),
    scope: d.scope ?? 'global',
    projectRoot: d.projectRoot ?? null,
  };
}

/** Instala ou atualiza uma skill do repo em um destino. Nunca sobrescreve cópia alterada no agente sem --force. */
export function installSkill(ctx: Ctx, lock: Lock, skill: Skill, d: Dest): Result {
  const res = (status: Result['status'], message?: string): Result => ({
    skill: skill.name,
    target: d.target,
    home: d.home,
    dir: d.dest,
    status,
    ...(message ? { message } : {}),
  });
  if (skill.issues.length) return res('error', `skill inválida: ${skill.issues.join('; ')}`);

  const isProject = d.scope === 'project';
  const rendered = renderOrError(skill, varsOf(ctx, d.projectRoot));
  if ('error' in rendered) return res('error', rendered.error);
  if (basename(d.dest) !== skill.name) return res('error', 'destino inválido (o nome da pasta deve ser o da skill)');
  // nunca instala dentro do repo ac-skills (nem por symlink): valores pessoais seriam renderizados nele
  const realDest = realPathLoose(d.dest);
  if (isInside(realDest, realPathLoose(ctx.repoRoot))) return res('error', 'o destino cai dentro do repositório ac-skills (talvez por symlink); recusado para não renderizar dados pessoais no repo');
  // destino dentro de um worktree git (projeto, ou ~/.claude em symlink para um repo de dotfiles):
  // skill com dados pessoais (ou privada) fica ignorada pelo git e nunca sobre arquivos já versionados
  const worktree = gitWorktreeOf(dirname(realDest));
  const inRepo = isProject || worktree !== null;
  const protect = inRepo && (skill.usesVariables || skill.visibility === 'private');
  if (protect) {
    const root = worktree ?? d.projectRoot;
    const tracked = root ? trackedFiles(root, realDest) : [];
    if (tracked.length) {
      return res('error', `há ${tracked.length} arquivo(s) versionado(s) no git em ${root ? relative(root, realDest) : d.dest}; remova do git (git rm -r --cached) antes de instalar aqui uma skill privada ou com dados pessoais`);
    }
  }
  const srcHash = rendered.hash;
  const entry = findEntry(lock, d.dest);
  let status: 'installed' | 'updated' = 'installed';

  if (existsSync(d.dest)) {
    const cur = hashDir(d.dest);
    if (cur === srcHash) {
      if (entry && entry.hash === srcHash) {
        // o .gitignore fica fora do hash: se alguém apagou, recria
        if (protect && !ctx.dryRun && !existsSync(join(d.dest, '.gitignore'))) writeFileSync(join(d.dest, '.gitignore'), '*\n');
        return res('up-to-date');
      }
      if (!ctx.dryRun) {
        if (protect && !existsSync(join(d.dest, '.gitignore'))) writeFileSync(join(d.dest, '.gitignore'), '*\n');
        writeMarker(d.dest, skill, ctx, inRepo);
        upsertEntry(lock, makeEntry(skill, d, srcHash, ctx));
      }
      return res('up-to-date', 'já idêntica ao repo; passou a ser gerenciada');
    }
    if (!entry && !ctx.force) return res('skipped', 'já existe e não é gerenciada pelo acs (use --force para sobrescrever)');
    if (entry && cur !== entry.hash && !ctx.force) return res('skipped', DRIFT_HINT);
    status = 'updated';
  }

  if (ctx.dryRun) return res(status, 'dry-run');
  writeSkill(rendered.files, d.dest, { gitignore: protect, modes: modesFor(skill, rendered.files) });
  writeMarker(d.dest, skill, ctx, inRepo);
  upsertEntry(lock, makeEntry(skill, d, srcHash, ctx));
  return res(status);
}

const SKILLS_PARENT = /[\\/]\.(claude|agents|codex|cursor)[\\/]skills$/;

/** O lockfile decide o que o acs apaga: confere que o caminho é mesmo uma instalação do acs (mesmo com --force). */
export function unsafeRemoval(entry: LockEntry): string | null {
  if (basename(entry.dir) !== entry.skill) return 'o caminho do lock não termina no nome da skill';
  if (!SKILLS_PARENT.test(dirname(entry.dir))) return 'o caminho do lock não está em uma pasta de skills (.claude, .agents, .codex ou .cursor)';
  try {
    const marker = JSON.parse(readFileSync(join(entry.dir, MARKER_FILE), 'utf8')) as { managedBy?: string; skill?: string };
    if (marker.managedBy !== 'ac-skills' || marker.skill !== entry.skill) return 'o marcador da pasta não é do acs para esta skill';
  } catch {
    return 'a pasta não tem o marcador do acs';
  }
  return null;
}

/** Tira do lock as entradas de projeto cuja pasta não existe mais. */
export function pruneMissingProjects(lock: Lock): LockEntry[] {
  const gone = lock.installs.filter((e) => e.scope === 'project' && e.projectRoot && !existsSync(e.projectRoot));
  lock.installs = lock.installs.filter((e) => !gone.includes(e));
  return gone;
}

export function removeInstalled(ctx: Ctx, lock: Lock, entry: LockEntry): Result {
  const res = (status: Result['status'], message?: string): Result => ({
    skill: entry.skill,
    target: entry.target,
    home: entry.home,
    dir: entry.dir,
    status,
    ...(message ? { message } : {}),
  });
  if (existsSync(entry.dir)) {
    const unsafe = unsafeRemoval(entry);
    if (unsafe) return res('error', `${unsafe}; não apaguei nada (confira o lockfile ou remova a entrada à mão)`);
    if (hashDir(entry.dir) !== entry.hash && !ctx.force) return res('skipped', DRIFT_HINT.replace('acs update --force', 'acs remove --force'));
    if (ctx.dryRun) return res('removed', 'dry-run');
    rmSync(entry.dir, { recursive: true, force: true });
    dropEntry(lock, entry.dir);
    return res('removed');
  }
  if (!ctx.dryRun) dropEntry(lock, entry.dir);
  return res('removed', 'pasta já não existia');
}

/** Atualiza todas as instalações gerenciadas (ou só as filtradas) a partir do repo. */
export function updateInstalled(
  ctx: Ctx,
  lock: Lock,
  skills: Skill[],
  filter: { names?: string[]; targets?: TargetId[]; prune?: boolean; scope?: Scope; projectRoot?: string | null; migrate?: boolean } = {},
): Result[] {
  const results: Result[] = [];
  for (const entry of [...lock.installs]) {
    if (filter.names && !filter.names.includes(entry.skill)) continue;
    if (filter.targets && !filter.targets.includes(entry.target)) continue;
    if (filter.scope && entry.scope !== filter.scope) continue;
    if (filter.projectRoot !== undefined && entry.projectRoot !== filter.projectRoot) continue;
    const skill = skills.find((s) => s.name === entry.skill);
    if (!skill) {
      if (filter.prune) {
        const r = removeInstalled(ctx, lock, entry);
        results.push({ ...r, message: `removida do repo${r.message ? `; ${r.message}` : ''}` });
      } else {
        results.push({
          skill: entry.skill,
          target: entry.target,
          home: entry.home,
          dir: entry.dir,
          status: 'skipped',
          message: 'não existe mais no repo (use "acs update --prune" ou "acs remove")',
        });
      }
      continue;
    }
    if (entry.scope === 'project' && entry.projectRoot && !existsSync(entry.projectRoot)) {
      results.push({ skill: entry.skill, target: entry.target, home: entry.home, dir: entry.dir, status: 'skipped', message: 'a pasta do projeto não existe mais (use "acs remove --stale" para limpar o lock)' });
      continue;
    }
    if (isLegacyCodex(entry)) {
      if (filter.migrate) {
        results.push(...migrateLegacyCodex(ctx, lock, skill, entry));
        continue;
      }
      const r = installSkill(ctx, lock, skill, { dest: entry.dir, home: entry.home, target: entry.target, scope: entry.scope, projectRoot: entry.projectRoot });
      results.push({ ...r, message: `${r.message ? `${r.message}; ` : ''}caminho legado do Codex: rode "acs update --migrate" para mover para .agents/skills` });
      continue;
    }
    results.push(installSkill(ctx, lock, skill, { dest: entry.dir, home: entry.home, target: entry.target, scope: entry.scope, projectRoot: entry.projectRoot }));
  }
  return results;
}

/** Move uma instalação do Codex de .codex/skills para .agents/skills (só remove a antiga se não houver drift). */
function migrateLegacyCodex(ctx: Ctx, lock: Lock, skill: Skill, entry: LockEntry): Result[] {
  const newDest = join(dirname(dirname(dirname(entry.dir))), '.agents', 'skills', entry.skill);
  const created = installSkill(ctx, lock, skill, { dest: newDest, home: entry.home, target: 'codex', scope: entry.scope, projectRoot: entry.projectRoot });
  if (created.status === 'error' || created.status === 'skipped') return [created];
  const removed = removeInstalled(ctx, lock, entry);
  return [{ ...created, message: 'migrada de .codex/skills para .agents/skills' }, removed];
}

export function stateOf(lock: Lock, skill: Skill, dest: string, vars: Vars): InstallState {
  if (!existsSync(dest)) return 'absent';
  const entry = findEntry(lock, dest);
  if (!entry) return 'unmanaged';
  const cur = hashDir(dest);
  if (cur !== entry.hash) return 'modified';
  const rendered = renderOrError(skill, vars);
  if ('error' in rendered) return 'unresolved';
  return cur === rendered.hash ? 'ok' : 'outdated';
}
