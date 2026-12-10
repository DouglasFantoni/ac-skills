import type { Skill } from './types.js';
import type { Resolved, Source, Vars } from './vars.js';

export interface VarRow {
  name: string;
  status: 'defined' | 'missing';
  source: Source | null;
  skills: string[];
  description: string;
  example: string;
}
export interface EnvRow {
  name: string;
  present: boolean;
  skills: string[];
  description: string;
}
export interface Missing {
  name: string;
  description: string;
  example: string;
}

/** Variáveis declaradas por todas as skills (nome -> skills que usam). */
export function declaredNames(skills: Skill[]): Set<string> {
  const out = new Set<string>();
  for (const s of skills) for (const n of Object.keys(s.manifest.variables)) out.add(n);
  return out;
}

/** Relatório só com nomes, origem e descrição: nunca valores. */
export function varsReport(skills: Skill[], resolved: Resolved, env: NodeJS.ProcessEnv = process.env): { vars: VarRow[]; env: EnvRow[] } {
  const vars = new Map<string, VarRow>();
  const envs = new Map<string, EnvRow>();
  for (const s of skills) {
    for (const [name, d] of Object.entries(s.manifest.variables)) {
      const row = vars.get(name) ?? {
        name,
        status: resolved.values[name] !== undefined ? ('defined' as const) : ('missing' as const),
        source: resolved.source[name] ?? null,
        skills: [],
        description: d.description,
        example: d.example,
      };
      row.skills.push(s.name);
      vars.set(name, row);
    }
    for (const [name, d] of Object.entries(s.manifest.env)) {
      const row = envs.get(name) ?? { name, present: env[name] !== undefined && env[name] !== '', skills: [], description: d.description };
      row.skills.push(s.name);
      envs.set(name, row);
    }
  }
  const byName = <T extends { name: string }>(a: T, b: T): number => a.name.localeCompare(b.name);
  return { vars: [...vars.values()].sort(byName), env: [...envs.values()].sort(byName) };
}

/** Template para preencher: agrupado por skill, sem nenhum valor real. */
export function varsTemplate(skills: Skill[]): Record<string, { variables: Record<string, { description: string; example: string; value: string }>; env: Record<string, { description: string }> }> {
  const out: ReturnType<typeof varsTemplate> = {};
  for (const s of skills) {
    const vk = Object.keys(s.manifest.variables);
    const ek = Object.keys(s.manifest.env);
    if (!vk.length && !ek.length) continue;
    out[s.name] = {
      variables: Object.fromEntries(vk.sort().map((n) => [n, { description: s.manifest.variables[n]!.description, example: s.manifest.variables[n]!.example, value: '' }])),
      env: Object.fromEntries(ek.sort().map((n) => [n, { description: s.manifest.env[n]!.description }])),
    };
  }
  return out;
}

/** Variáveis declaradas pelas skills dadas que ainda não têm valor. */
export function missingFor(skills: Skill[], values: Vars): Missing[] {
  const seen = new Map<string, Missing>();
  for (const s of skills) {
    for (const [name, d] of Object.entries(s.manifest.variables)) {
      if (values[name] === undefined && !seen.has(name)) seen.set(name, { name, description: d.description, example: d.example });
    }
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}
