import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFrontmatter } from './frontmatter.js';
import { readManifest } from './manifest.js';
import { listFiles } from './hash.js';
import { buildSkillFiles } from './render.js';
import { SECRET_PREFIX } from './vars.js';
import type { Skill, Visibility } from './types.js';

export const NAME_RE = /^ac-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SEMVER_RE = /^\d+\.\d+\.\d+$/;

/** Todo SKILL.md do repo precisa ter esta linha (o repositório é a fonte da verdade). */
export const SOURCE_NOTICE = '> **Fonte da verdade:**';

function findSymlinks(dir: string, rel = ''): string[] {
  const out: string[] = [];
  for (const ent of readdirSync(join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${ent.name}` : ent.name;
    if (ent.isSymbolicLink()) out.push(r);
    else if (ent.isDirectory() && ent.name !== '.git' && ent.name !== 'node_modules') out.push(...findSymlinks(dir, r));
  }
  return out;
}

function readSkill(dir: string, category: string, folder: string): Skill {
  const issues: string[] = [];
  const warnings: string[] = [];
  const manifest = readManifest(dir);
  const skill: Skill = { name: folder, category, dir, description: '', version: null, visibility: null, issues, warnings, manifest, usesVariables: false };
  const file = join(dir, 'SKILL.md');
  if (!existsSync(file)) {
    issues.push('SKILL.md ausente');
    return skill;
  }
  const text = readFileSync(file, 'utf8');
  const fm = parseFrontmatter(text);
  if (!fm) {
    issues.push('frontmatter ausente ou inválido');
    return skill;
  }

  const fmName = typeof fm.name === 'string' ? fm.name : '';
  if (fmName !== folder) issues.push(`name ("${fmName}") diferente da pasta ("${folder}")`);
  if (!NAME_RE.test(folder)) issues.push('nome deve ter o prefixo ac- (minúsculas e hífens)');

  skill.description = typeof fm.description === 'string' ? fm.description.trim() : '';
  if (!skill.description) issues.push('description ausente');

  const metaRaw = fm.metadata;
  const meta: Record<string, string> = typeof metaRaw === 'object' && metaRaw !== null ? metaRaw : {};
  if (meta.category !== category) issues.push(`metadata.category ("${meta.category ?? ''}") diferente da pasta ("${category}")`);
  if (meta.visibility === 'private' || meta.visibility === 'public') skill.visibility = meta.visibility as Visibility;
  else issues.push('metadata.visibility deve ser private ou public');
  if (meta.version && SEMVER_RE.test(meta.version)) skill.version = meta.version;
  else issues.push('metadata.version deve ser semver (x.y.z)');

  if (skill.description.length > 1024) issues.push(`description com ${skill.description.length} caracteres (limite: 1024)`);
  const body = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (!body.includes(`\n${SOURCE_NOTICE}`)) issues.push(`aviso "${SOURCE_NOTICE}" ausente no SKILL.md`);
  else if (!/^---\n[\s\S]*?\n---[ \t]*\n\s*> \*\*Fonte da verdade:\*\*/.test(body)) issues.push(`aviso "${SOURCE_NOTICE}" deve vir logo após o frontmatter`);

  for (const link of findSymlinks(dir)) issues.push(`link simbólico na skill (${link}): não é copiado nem conta no hash; use arquivo real`);
  for (const rel of listFiles(dir)) {
    const head = readFileSync(join(dir, rel)).subarray(0, 2);
    if ((head[0] === 0xff && head[1] === 0xfe) || (head[0] === 0xfe && head[1] === 0xff)) issues.push(`${rel}: UTF-16 (placeholders não seriam renderizados nem validados); salve como UTF-8`);
  }

  // variáveis: o que é usado precisa estar declarado em acs.json; segredo nunca é placeholder
  issues.push(...manifest.issues);
  const built = buildSkillFiles(dir, {});
  skill.usesVariables = built.used.size > 0;
  for (const name of [...built.used].sort()) {
    if (name.startsWith(SECRET_PREFIX)) issues.push(`placeholder de segredo (${name}) no conteúdo: leia de variável de ambiente em runtime e declare em "env" no acs.json`);
    else if (!manifest.variables[name]) issues.push(`variável ${name} usada mas não declarada em acs.json`);
  }
  for (const name of Object.keys(manifest.variables)) {
    if (!built.used.has(name)) warnings.push(`variável ${name} declarada em acs.json mas não usada`);
  }
  return skill;
}

export function discoverSkills(repoRoot: string): Skill[] {
  const root = join(repoRoot, 'skills');
  if (!existsSync(root)) throw new Error(`Pasta skills/ não encontrada em ${repoRoot} (use --repo).`);
  const skills: Skill[] = [];
  for (const cat of readdirSync(root, { withFileTypes: true })) {
    if (!cat.isDirectory() || cat.name.startsWith('.')) continue;
    for (const ent of readdirSync(join(root, cat.name), { withFileTypes: true })) {
      if (!ent.isDirectory() || ent.name.startsWith('.')) continue;
      skills.push(readSkill(join(root, cat.name, ent.name), cat.name, ent.name));
    }
  }
  const seen = new Map<string, Skill>();
  for (const s of skills) {
    const prev = seen.get(s.name);
    if (prev) {
      prev.issues.push(`nome duplicado (também em ${s.category}/)`);
      s.issues.push(`nome duplicado (também em ${prev.category}/)`);
    } else {
      seen.set(s.name, s);
    }
  }
  return skills.sort((a, b) => a.name.localeCompare(b.name));
}

export function resolveSkill(skills: Skill[], query: string): Skill | undefined {
  const bare = query.includes('/') ? (query.split('/').pop() as string) : query;
  return skills.find((s) => s.name === bare) ?? skills.find((s) => s.name === `ac-${bare}`);
}
