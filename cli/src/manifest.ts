import { existsSync } from 'node:fs';
import { readJsonFile } from './json.js';
import { join } from 'node:path';
import { RESERVED_PREFIX, SECRET_PREFIX, VAR_NAME } from './vars.js';

/** Declaração das variáveis de uma skill (JSON puro, sem parser YAML). Fica na raiz da skill. */
export const MANIFEST_FILE = 'acs.json';
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

export interface VarDecl {
  description: string;
  /** Exemplo FALSO, só para orientar quem preenche. */
  example: string;
}
export interface EnvDecl {
  description: string;
}
export interface Manifest {
  /** Variáveis renderizadas como placeholders AC_* */
  variables: Record<string, VarDecl>;
  /** Variáveis de ambiente lidas em runtime pela skill (segredos); nunca vão para arquivo */
  env: Record<string, EnvDecl>;
  issues: string[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function readManifest(dir: string): Manifest {
  const out: Manifest = { variables: {}, env: {}, issues: [] };
  const file = join(dir, MANIFEST_FILE);
  if (!existsSync(file)) return out;
  let raw: unknown;
  try {
    raw = readJsonFile(file);
  } catch {
    out.issues.push(`${MANIFEST_FILE}: JSON inválido`);
    return out;
  }
  if (!isObj(raw)) {
    out.issues.push(`${MANIFEST_FILE}: esperado um objeto com "variables" e/ou "env"`);
    return out;
  }
  for (const k of Object.keys(raw)) if (k !== 'variables' && k !== 'env') out.issues.push(`${MANIFEST_FILE}: chave desconhecida "${k}"`);

  const section = (key: 'variables' | 'env'): void => {
    const sec = raw[key];
    if (sec === undefined) return;
    if (!isObj(sec)) {
      out.issues.push(`${MANIFEST_FILE}: "${key}" deve ser um objeto`);
      return;
    }
    for (const [name, decl] of Object.entries(sec)) {
      if (key === 'variables') {
        if (!VAR_NAME.test(name)) out.issues.push(`${MANIFEST_FILE}: variável "${name}" fora do padrão AC_MAIUSCULAS`);
        else if (name.startsWith(SECRET_PREFIX)) out.issues.push(`${MANIFEST_FILE}: segredo "${name}" não pode ser variável; declare em "env" e leia do ambiente`);
        else if (name.startsWith(RESERVED_PREFIX)) out.issues.push(`${MANIFEST_FILE}: ${RESERVED_PREFIX}* é reservado`);
      } else if (!ENV_NAME.test(name)) out.issues.push(`${MANIFEST_FILE}: nome de env inválido "${name}"`);
      else if (name.startsWith('AC_')) out.issues.push(`${MANIFEST_FILE}: env "${name}" não pode começar com AC_ (use "variables" ou outro nome)`);

      if (!isObj(decl)) {
        out.issues.push(`${MANIFEST_FILE}: ${key}.${name} deve ser um objeto`);
        continue;
      }
      const allowed = key === 'variables' ? ['description', 'example'] : ['description'];
      for (const f of Object.keys(decl)) if (!allowed.includes(f)) out.issues.push(`${MANIFEST_FILE}: campo desconhecido "${f}" em ${key}.${name}`);
      const description = typeof decl.description === 'string' ? decl.description.trim() : '';
      if (!description) out.issues.push(`${MANIFEST_FILE}: ${key}.${name} precisa de "description"`);
      if (key === 'variables') {
        const example = typeof decl.example === 'string' ? decl.example : '';
        out.variables[name] = { description, example };
      } else out.env[name] = { description };
    }
  };
  section('variables');
  section('env');
  return out;
}
