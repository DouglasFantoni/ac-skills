#!/usr/bin/env node
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { type Ctx, installSkill, pruneMissingProjects, removeInstalled, stateOf, updateInstalled } from './core.js';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { assertProjectRoot, resolveProjectRoot } from './project.js';
import { canPrompt, fillMissing, readSecretLine, readlinePrompter } from './prompt.js';
import { type Scope, projectVarsFile, resolveVars, setVar, unsetVar, varsFile } from './vars.js';
import { declaredNames, missingFor, varsReport, varsTemplate } from './varscmd.js';
import { type HomeChoice, defaultHomeDeps, resolveHomes } from './env.js';
import { gitInfo } from './git.js';
import { acquireLock, defaultLockFile, readLock, writeLock } from './lock.js';
import { discoverSkills, resolveSkill } from './skills.js';
import { parseTargets, targetDir } from './targets.js';
import type { Home, Result, Skill } from './types.js';

const HELP = `acs: instalador das skills do repositório ac-skills

FONTE DA VERDADE: o repositório. Nunca edite a cópia instalada no agente.
Fluxo: edite a skill no repo -> commite -> rode "acs update".

VARIÁVEIS: o repo guarda só \{{AC_NOME}}; cada skill as declara em acs.json. Os valores ficam em
~/.skills-manager/vars.json (global) ou .acs/vars.json (projeto) e no ambiente (precedência:
projeto > ambiente > global) e são preenchidos na instalação. Segredos nunca são renderizados:
ficam em variável de ambiente lida em runtime.

Uso:
  acs install <skill...>        instala skills (nome com ou sem o prefixo ac-)
  acs install --category <cat>  instala uma categoria inteira
  acs install --all             instala tudo
  acs update [skill...]         atualiza as instaladas a partir do repo
  acs remove <skill...>         remove as instaladas
  acs list                      skills do repo e estado em cada agente
  acs validate                  valida nomes, frontmatter e aviso de fonte da verdade
  acs vars [--json]             variáveis declaradas pelas skills, origem e o que falta (nunca mostra valores)
  acs vars --template [--skill s]  template JSON por skill, sem valores
  acs vars set <AC_NOME> [--project] [--force]   grava; em terminal pede o valor sem eco, senão lê do stdin
  acs vars unset <AC_NOME> [--project]
  acs where                     mostra ambiente, repo e diretórios de destino

Opções:
  -t, --target <lista>   claude,cursor,codex ou all (padrão: claude,codex; o Cursor já lê esses diretórios)
      --home <onde>      auto | linux | windows | both (padrão: auto; "windows"/"both" só dentro do WSL)
  -c, --category <cat>   categoria (install)
      --all              todas as skills (install)
      --project          instala/atualiza/lista/remove na pasta do projeto (.claude/skills, .agents/skills, .cursor/skills)
      --project-dir <p>  raiz do projeto (padrão: raiz do repo git do diretório atual)
      --scope <s>        vars set/unset e perguntas: global (padrão) ou project (--project implica project)
      --no-prompt        não pergunta variáveis faltantes (use em agentes e CI)
      --json / --template / --skill <nome>   saída de "acs vars"
  -f, --force            sobrescreve/remove mesmo com alteração local ou cópia não gerenciada
  -n, --dry-run          mostra o que faria sem alterar nada
      --prune            update: remove instalações de skills que saíram do repo
      --migrate          update: move instalações antigas do Codex (.codex/skills) para .agents/skills
      --stale            remove: tira do lock os projetos cuja pasta não existe mais
      --home             (remove age em todos os homes; use --target para restringir o agente)
      --repo <caminho>   raiz do repo (padrão: a do próprio CLI; ou AC_SKILLS_REPO)
  -h, --help             esta ajuda
`;

const ICON: Record<Result['status'], string> = {
  installed: '+',
  updated: '~',
  'up-to-date': '=',
  skipped: '!',
  removed: '-',
  error: 'x',
};

function print(r: Result): void {
  const where = `${r.target}@${r.home}`;
  console.log(`${ICON[r.status]} ${r.skill} -> ${where}  ${r.dir}${r.message ? `  (${r.message})` : ''}`);
}

function summarize(results: Result[]): number {
  if (!results.length) console.log('Nada a fazer.');
  const bad = results.filter((r) => r.status === 'error' || r.status === 'skipped').length;
  if (bad) console.error(`\n${bad} item(ns) não aplicado(s): veja as linhas com "!" ou "x".`);
  return bad ? 1 : 0;
}

async function readValue(): Promise<string> {
  // terminal: pede sem eco (nada vai para o histórico do shell nem para a tela)
  if (process.stdin.isTTY && process.stdout.isTTY) return readSecretLine('valor (não aparece na tela): ');
  if (process.stdin.isTTY) throw new Error('sem terminal de saída: passe o valor pelo stdin (não use argumento: apareceria no histórico e no ps)');
  let raw: string;
  try {
    raw = readFileSync(0, 'utf8');
  } catch {
    throw new Error('não consegui ler o valor do stdin');
  }
  return raw.replace(/^\uFEFF/, '').replace(/\r?\n$/, '');
}

async function main(): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: process.argv.slice(2),
      allowPositionals: true,
      options: {
        target: { type: 'string', short: 't' },
        home: { type: 'string' },
        category: { type: 'string', short: 'c' },
        all: { type: 'boolean' },
        force: { type: 'boolean', short: 'f' },
        'dry-run': { type: 'boolean', short: 'n' },
        prune: { type: 'boolean' },
        migrate: { type: 'boolean' },
        stale: { type: 'boolean' },
        repo: { type: 'string' },
        project: { type: 'boolean' },
        'project-dir': { type: 'string' },
        scope: { type: 'string' },
        'no-prompt': { type: 'boolean' },
        json: { type: 'boolean' },
        template: { type: 'boolean' },
        skill: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (e) {
    console.error((e as Error).message);
    return 2;
  }
  const { values, positionals } = parsed;
  const [command, ...args] = positionals;
  if (values.help || !command || command === 'help') {
    console.log(HELP);
    return command || values.help ? 0 : 2;
  }

  const repoRoot = resolve(values.repo ?? process.env.AC_SKILLS_REPO ?? resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'));
  const homeChoice = (values.home ?? 'auto') as HomeChoice;
  if (!['auto', 'linux', 'windows', 'both'].includes(homeChoice)) {
    console.error('--home deve ser auto, linux, windows ou both');
    return 2;
  }
  if (values.scope && values.scope !== 'global' && values.scope !== 'project') {
    console.error('--scope deve ser global ou project');
    return 2;
  }
  let releaseLock: (() => void) | null = null;
  const gitI = gitInfo(repoRoot);
  const lockFile = defaultLockFile();
  const header = `repo: ${repoRoot} @ ${gitI.commit ?? 'sem commits'}${gitI.dirty ? ' (alterações NÃO commitadas)' : ''}`;

  try {
    const skills = discoverSkills(repoRoot);
    const declared = declaredNames(skills);

    // escopo: global (padrão) ou projeto (--project / --project-dir)
    const projectMode = !!values.project || !!values['project-dir'];
    const explicitScope = values.scope as Scope | undefined;
    // --scope project sem --project gravaria em qualquer pasta: só "vars" aceita (e resolve a raiz com as mesmas guardas)
    if (explicitScope === 'project' && !projectMode && command !== 'vars') throw new Error('--scope project exige --project (ou --project-dir).');
    if (explicitScope === 'global' && projectMode && command === 'vars') throw new Error('--scope global conflita com --project.');
    // em "vars", --project/--project-dir implica o escopo project (antes gravava no global sem avisar)
    const scopeForVars: Scope = explicitScope ?? (projectMode && command === 'vars' ? 'project' : 'global');
    let projectRoot: string | null = null;
    const staleOnly = command === 'remove' && !!values.stale;
    if (!staleOnly && (projectMode || (command === 'vars' && scopeForVars === 'project'))) {
      if (projectMode && values.home && values.home !== 'auto') throw new Error('--project não combina com --home (o projeto é uma pasta só).');
      const deps = defaultHomeDeps();
      const homesToAvoid = [deps.nativeHome ?? homedir()];
      if (deps.runtime === 'wsl') {
        const w = deps.windowsHome();
        if (w) homesToAvoid.push(w);
      }
      try {
        projectRoot = resolveProjectRoot(values['project-dir']);
      } catch (e) {
        // remover uma instalação cuja pasta de projeto sumiu: casa pelo caminho informado
        if (command !== 'remove' || !values['project-dir']) throw e;
        projectRoot = resolve(values['project-dir']);
      }
      if (existsSync(projectRoot)) assertProjectRoot(projectRoot, { homes: homesToAvoid, repoRoot });
    }
    const varsFor = (root: string | null): Record<string, string> => resolveVars({ projectRoot: root, declared }).values;
    const ctx: Ctx = {
      repoRoot,
      force: !!values.force,
      dryRun: !!values['dry-run'],
      git: gitI,
      vars: varsFor(projectMode ? projectRoot : null),
      varsFor,
    };
    const mutating = ['install', 'update', 'remove'].includes(command) && !ctx.dryRun;
    releaseLock = mutating ? await acquireLock(lockFile) : null;
    const lock = readLock(lockFile);
    const save = (): void => {
      if (!ctx.dryRun) writeLock(lockFile, lock);
    };
    const scope: Scope = projectMode ? 'project' : 'global';
    const homesFor = (): Home[] => (projectMode ? [{ label: 'project', path: projectRoot as string }] : resolveHomes(homeChoice));
    const destFor = (h: Home, t: Parameters<typeof targetDir>[1], name: string): string => join(targetDir(h.path, t), name);
    const refresh = (): void => {
      ctx.vars = varsFor(projectMode ? projectRoot : null);
    };

    /** Pergunta (só em terminal) as variáveis que faltam e grava no escopo escolhido. */
    const ensureVars = async (forSkills: Skill[]): Promise<void> => {
      const missing = missingFor(forSkills, ctx.vars);
      if (!missing.length) return;
      if (!canPrompt({ noPrompt: !!values['no-prompt'], dryRun: ctx.dryRun })) return;
      console.log(`Faltam ${missing.length} variável(is): ${missing.map((m) => m.name).join(', ')}. Valores ficam só em ${scopeForVars === 'project' ? '.acs/vars.json do projeto' : varsFile()}; segredos NÃO se digitam aqui.`);
      const targetRoot = scopeForVars === 'project' ? projectRoot : null;
      await fillMissing(missing, readlinePrompter(), (name, value) => {
        setVar(name, value, { scope: scopeForVars, projectRoot: targetRoot, force: false });
      });
      refresh();
    };
    const hintMissing = (results: Result[]): void => {
      if (results.some((r) => r.message?.includes('variáveis sem valor'))) {
        console.log('\ndica: defina com: printf \'valor\' | acs vars set <AC_NOME>  (veja "acs vars" e "acs vars --template"); em agente, use a skill ac-skills-manager.');
      }
    };

    switch (command) {
      case 'validate': {
        let bad = 0;
        for (const s of skills) {
          if (s.issues.length) {
            bad++;
            console.log(`x ${s.category}/${s.name}`);
            for (const i of s.issues) console.log(`    - ${i}`);
          } else console.log(`ok ${s.category}/${s.name}`);
          for (const w of s.warnings) console.log(`    ~ aviso: ${w}`);
        }
        console.log(bad ? `\n${bad} skill(s) com problema.` : `\n${skills.length} skill(s) válidas.`);
        return bad ? 1 : 0;
      }

      case 'vars': {
        const sub = args[0];
        if (sub === 'set' || sub === 'unset') {
          const name = args[1];
          if (!name) throw new Error(`uso: acs vars ${sub} <AC_NOME>`);
          const root = scopeForVars === 'project' ? projectRoot : null;
          if (sub === 'set') {
            const r = setVar(name, await readValue(), { scope: scopeForVars, projectRoot: root, force: !!values.force });
            console.log(`${name}: ${r === 'created' ? 'gravada' : r === 'updated' ? 'atualizada' : 'sem alteração'} (${scopeForVars === 'project' ? projectVarsFile(root as string) : varsFile()})`);
          } else {
            console.log(unsetVar(name, { scope: scopeForVars, projectRoot: root }) ? `${name}: removida` : `${name}: não estava definida`);
          }
          return 0;
        }
        if (sub) throw new Error(`subcomando desconhecido: vars ${sub} (use set ou unset)`);

        const chosen = values.skill ? skills.filter((s) => s.name === (resolveSkill(skills, values.skill as string)?.name ?? values.skill)) : skills;
        if (values.skill && !chosen.length) throw new Error(`skill não encontrada: "${values.skill}"`);
        if (values.template) {
          console.log(JSON.stringify(varsTemplate(chosen), null, 2));
          return 0;
        }
        const resolved = resolveVars({ projectRoot, declared });
        const report = varsReport(chosen, resolved);
        if (values.json) {
          console.log(JSON.stringify({ globalFile: varsFile(), projectFile: projectRoot ? projectVarsFile(projectRoot) : null, ...report }, null, 2));
        } else {
          console.log(`global: ${varsFile()}${projectRoot ? `\nprojeto: ${projectVarsFile(projectRoot)}` : ''}`);
          if (!report.vars.length && !report.env.length) console.log('Nenhuma skill declara variáveis.');
          for (const v of report.vars) console.log(`${(v.status === 'defined' ? `definida (${v.source})` : 'FALTA').padEnd(18)} ${v.name}  (${v.skills.join(', ')})  ${v.description}`);
          for (const e of report.env) console.log(`${(e.present ? 'ambiente: ok' : 'ambiente: ausente').padEnd(18)} ${e.name}  (${e.skills.join(', ')})  ${e.description}`);
        }
        return report.vars.some((v) => v.status === 'missing') ? 1 : 0;
      }

      case 'where': {
        const deps = defaultHomeDeps();
        console.log(`ambiente: ${deps.runtime}\n${header}\nlockfile: ${lockFile}\nvars global: ${varsFile()}${projectRoot ? `\nprojeto: ${projectRoot}\nvars projeto: ${projectVarsFile(projectRoot)}` : ''}`);
        if (projectRoot) {
          console.log('\n--project:');
          for (const t of parseTargets('all')) console.log(`  ${t}  ${targetDir(projectRoot, t)}`);
          return 0;
        }
        for (const choice of ['auto', 'both'] as HomeChoice[]) {
          try {
            const homes = resolveHomes(choice, deps);
            console.log(`\n--home ${choice}:`);
            for (const h of homes) for (const t of parseTargets('all')) console.log(`  ${t}@${h.label}  ${targetDir(h.path, t)}`);
          } catch (e) {
            console.log(`\n--home ${choice}: ${(e as Error).message}`);
          }
        }
        return 0;
      }

      case 'list': {
        const homes = homesFor();
        const targets = parseTargets(values.target);
        console.log(header);
        for (const s of skills) {
          const states = homes.flatMap((h) =>
            targets.map((t) => `${t}${homes.length > 1 ? `@${h.label}` : ''}:${stateOf(lock, s, destFor(h, t, s.name), varsFor(projectMode ? projectRoot : null))}`),
          );
          const flag = s.issues.length ? '  [INVÁLIDA: rode acs validate]' : '';
          console.log(`${s.name}  ${s.category}  v${s.version ?? '?'}  ${s.visibility ?? '?'}  ${states.join(' ')}${flag}`);
        }
        return 0;
      }

      case 'install': {
        let chosen: Skill[] = [];
        if (values.all) chosen = skills;
        else if (values.category) {
          chosen = skills.filter((s) => s.category === values.category);
          if (!chosen.length) throw new Error(`categoria sem skills: "${values.category}"`);
        } else if (args.length) {
          for (const q of args) {
            const s = resolveSkill(skills, q);
            if (!s) throw new Error(`skill não encontrada: "${q}". Disponíveis: ${skills.map((x) => x.name).join(', ') || '(nenhuma)'}`);
            if (!chosen.includes(s)) chosen.push(s);
          }
        } else throw new Error('informe a(s) skill(s), --category ou --all');

        const homes = homesFor();
        const targets = parseTargets(values.target);
        console.log(header);
        if (projectMode) console.log(`projeto: ${projectRoot}`);
        await ensureVars(chosen);
        const results: Result[] = [];
        for (const s of chosen)
          for (const h of homes)
            for (const t of targets)
              results.push(installSkill(ctx, lock, s, { dest: destFor(h, t, s.name), home: h.label, target: t, scope, projectRoot: projectMode ? projectRoot : null }));
        results.forEach(print);
        save();
        if (projectMode) {
          const nativeHome = defaultHomeDeps().nativeHome;
          for (const s of chosen) {
            if (targets.includes('claude') && existsSync(join(targetDir(nativeHome, 'claude'), s.name))) {
              console.log(`\naviso: ${s.name} também está instalada globalmente. O Claude Code dá prioridade à skill pessoal sobre a de projeto, então a cópia do projeto pode ser ignorada.`);
            }
            if (s.usesVariables || s.visibility === 'private') console.log(`aviso: ${s.name} contém dados pessoais ou é privada: a pasta ficou ignorada pelo git (.gitignore dentro da skill). Não use "git add -f".`);
          }
        } else if (homes.length === 1 && homes[0]?.label === 'linux') console.log('\ndica: no WSL, use --home both para instalar também no Windows.');
        hintMissing(results);
        return summarize(results);
      }

      case 'update': {
        console.log(header);
        if (projectMode) console.log(`projeto: ${projectRoot}`);
        const filter = {
          ...(args.length ? { names: args.map((q) => resolveSkill(skills, q)?.name ?? q) } : {}),
          ...(values.target ? { targets: parseTargets(values.target) } : {}),
          ...(values.prune ? { prune: true } : {}),
          ...(values.migrate ? { migrate: true } : {}),
          scope,
          projectRoot: projectMode ? projectRoot : null,
        };
        const installed = new Set(lock.installs.filter((e) => e.scope === scope && (!projectMode || e.projectRoot === projectRoot)).map((e) => e.skill));
        await ensureVars(skills.filter((s) => installed.has(s.name) && (!filter.names || filter.names.includes(s.name))));
        const results = updateInstalled(ctx, lock, skills, filter);
        results.forEach(print);
        save();
        if (ctx.git.dirty) console.log('\naviso: o repo tem alterações não commitadas; a cópia instalada reflete o working tree. Commite para registrar a versão.');
        hintMissing(results);
        return summarize(results);
      }

      case 'remove': {
        if (values.stale) {
          const gone = pruneMissingProjects(lock);
          for (const e of gone) console.log(`- ${e.skill} -> ${e.target}  (projeto removido: ${e.projectRoot}; entrada tirada do lock)`);
          if (!gone.length) console.log('Nada a fazer: nenhum projeto sumido no lock.');
          save();
          return 0;
        }
        if (!args.length) throw new Error('informe a(s) skill(s) a remover');
        const names = args.map((q) => resolveSkill(skills, q)?.name ?? q);
        const targets = values.target ? parseTargets(values.target) : null;
        const entries = lock.installs.filter(
          (e) => names.includes(e.skill) && (!targets || targets.includes(e.target)) && e.scope === scope && (!projectMode || e.projectRoot === projectRoot),
        );
        if (!entries.length) throw new Error(`nada instalado e gerenciado pelo acs com esses nomes${projectMode ? ' neste projeto' : ' (global; use --project para os de projeto)'}`);
        const results = entries.map((e) => removeInstalled(ctx, lock, e));
        results.forEach(print);
        save();
        return summarize(results);
      }

      default:
        console.error(`comando desconhecido: ${command}\n`);
        console.log(HELP);
        return 2;
    }
  } catch (e) {
    console.error(`erro: ${(e as Error).message}`);
    return 1;
  } finally {
    releaseLock?.();
  }
}

main().then((code) => process.exit(code));
