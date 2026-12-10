import { chmodSync, existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { readJsonFile } from './json.js';
import { trackedFiles } from './project.js';

/**
 * `{{AC_NOME}}` é variável; `\{{AC_NOME}}` é texto literal (a barra é removida na renderização).
 * Barras invertidas logo antes do placeholder contam em pares: cada `\\` vira uma `\` literal e,
 * se sobrar uma barra ímpar, o placeholder é literal. Ex.: `C:\Users\\{{AC_OS_USER}}` vira
 * `C:\Users\<valor>` (caminho Windows); `\{{AC_X}}` continua literal.
 */
/** Fábrica: uma regex /g nova a cada uso (evita lastIndex compartilhado entre módulos). */
export const placeholderRe = (): RegExp => /(\\*)\{\{(AC_[A-Z][A-Z0-9_]*)\}\}/g;
export const SECRET_PREFIX = 'AC_SECRET_';
/** Prefixo reservado para configuração do próprio acs (AC_SKILLS_REPO, AC_SKILLS_STATE). */
export const RESERVED_PREFIX = 'AC_SKILLS_';
export const VAR_NAME = /^AC_[A-Z][A-Z0-9_]*$/;
const MAX_VALUE = 4096;

export type Vars = Record<string, string>;
export type { Scope } from './types.js';
import type { Scope } from './types.js';
export type Source = 'env' | 'project' | 'global';

export const stateDir = (): string => process.env.AC_SKILLS_STATE ?? join(homedir(), '.skills-manager');
export const varsFile = (): string => join(stateDir(), 'vars.json');
export const projectVarsFile = (root: string): string => join(root, '.acs', 'vars.json');

/** Nunca inclui trecho do conteúdo na mensagem (o Node cita pedaços do JSON, que são os valores). */
export function loadVars(file: string = varsFile()): Vars {
  if (!existsSync(file)) return {};
  let raw: unknown;
  try {
    raw = readJsonFile(file);
  } catch {
    throw new Error(`vars.json inválido (JSON malformado): ${file}`);
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error(`vars.json inválido (esperado um objeto): ${file}`);
  const out: Vars = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v !== 'string') continue;
    // valor com quebra de linha/controle injetaria texto (ex.: chaves de frontmatter) em toda skill renderizada
    const bad = invalidValue(v);
    if (bad) throw new Error(`${k} em ${file}: ${bad}`);
    out[k] = v;
  }
  return out;
}

/** Motivo de um valor não ser aceito (sem citar o valor), ou null. */
export function invalidValue(value: string): string | null {
  if (!value) return 'valor vazio';
  if (value.length > MAX_VALUE) return `valor longo demais (máximo ${MAX_VALUE} caracteres)`;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value)) return 'valor com quebra de linha ou caractere de controle';
  if (value.includes('\uFFFD')) return 'valor com caractere inválido (encoding); no PowerShell use $OutputEncoding = [Text.UTF8Encoding]::new() ou defina pelo terminal do WSL';
  return null;
}

export interface Resolved {
  values: Vars;
  /** De onde veio cada valor (nunca o valor). */
  source: Record<string, Source>;
}

export interface ResolveOpts {
  projectRoot?: string | null;
  /** Nomes declarados pelas skills: do ambiente só entram estes. Sem isto, qualquer AC_* permitido. */
  declared?: ReadonlySet<string>;
  env?: NodeJS.ProcessEnv;
}

/** Precedência: projeto > ambiente > global. O ambiente só contribui com nomes declarados (nunca segredo nem AC_SKILLS_*). */
export function resolveVars(opts: ResolveOpts = {}): Resolved {
  const env = opts.env ?? process.env;
  const values: Vars = {};
  const source: Record<string, Source> = {};
  for (const [k, v] of Object.entries(loadVars())) {
    values[k] = v;
    source[k] = 'global';
  }
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined || v === '' || !VAR_NAME.test(k) || k.startsWith(SECRET_PREFIX) || k.startsWith(RESERVED_PREFIX)) continue;
    if (opts.declared && !opts.declared.has(k)) continue;
    const bad = invalidValue(v);
    if (bad) throw new Error(`variável de ambiente ${k}: ${bad}`);
    values[k] = v;
    source[k] = 'env';
  }
  if (opts.projectRoot) {
    assertProjectVarsUntracked(opts.projectRoot);
    for (const [k, v] of Object.entries(loadVars(projectVarsFile(opts.projectRoot)))) {
      values[k] = v;
      source[k] = 'project';
    }
  }
  return { values, source };
}

/** .acs/vars.json versionado (ex.: repo clonado de terceiros) teria a maior precedência e injetaria texto: recusa. */
export function assertProjectVarsUntracked(root: string): void {
  const tracked = trackedFiles(root, '.acs');
  if (tracked.length) throw new Error('.acs/ está versionado no git deste projeto; valores de um repo não são confiáveis. Remova do git (git rm -r --cached .acs).');
}

function writeVarsFile(file: string, data: Vars, isProject: boolean): void {
  const dir = dirname(file);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (isProject && !existsSync(join(dir, '.gitignore'))) writeFileSync(join(dir, '.gitignore'), '*\n');
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
  try {
    chmodSync(tmp, 0o600);
  } catch {
    /* drvfs/Windows: sem efeito */
  }
  renameSync(tmp, file);
}

export interface ScopeOpts {
  scope: Scope;
  projectRoot?: string | null;
}

function fileFor(o: ScopeOpts): string {
  if (o.scope === 'project') {
    if (!o.projectRoot) throw new Error('escopo project exige uma raiz de projeto');
    return projectVarsFile(o.projectRoot);
  }
  return varsFile();
}

export function checkName(name: string): void {
  if (!VAR_NAME.test(name)) throw new Error(`nome inválido: "${name}" (use AC_MAIUSCULAS_COM_UNDERSCORE)`);
  if (name.startsWith(SECRET_PREFIX)) throw new Error('segredos não entram em vars.json: use variável de ambiente.');
  if (name.startsWith(RESERVED_PREFIX)) throw new Error(`${RESERVED_PREFIX}* é reservado ao próprio acs.`);
}

/** Grava um valor. Se já existe outro valor, exige force. Mensagens só citam nomes, nunca valores. */
export function setVar(name: string, value: string, o: ScopeOpts & { force?: boolean }): 'created' | 'updated' | 'unchanged' {
  checkName(name);
  const bad = invalidValue(value);
  if (bad) throw new Error(bad);
  if (o.scope === 'project' && o.projectRoot) assertProjectVarsUntracked(o.projectRoot);
  const file = fileFor(o);
  const cur = loadVars(file);
  const had = cur[name];
  if (had === value) return 'unchanged';
  if (had !== undefined && !o.force) throw new Error(`${name} já tem outro valor em ${file}; confirme e use --force para sobrescrever`);
  writeVarsFile(file, { ...cur, [name]: value }, o.scope === 'project');
  return had === undefined ? 'created' : 'updated';
}

export function unsetVar(name: string, o: ScopeOpts): boolean {
  checkName(name);
  const file = fileFor(o);
  const cur = loadVars(file);
  if (cur[name] === undefined) return false;
  delete cur[name];
  writeVarsFile(file, cur, o.scope === 'project');
  return true;
}
