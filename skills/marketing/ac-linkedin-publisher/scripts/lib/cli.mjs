// Comandos. Cada um devolve {exit, text, ...dados}; so o main imprime, entao --json nunca muda o exit code.
import { existsSync, rmSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { buildBrief } from './brief.mjs';
import { discover, readSitemap } from './discover.mjs';
import { EXIT, LiError, blocked } from './errors.mjs';
import { canonicalKey, extractArticle } from './extract.mjs';
import { loadFacts } from './facts.mjs';
import { lint } from './lint.mjs';
import { report, runStatus } from './metrics.mjs';
import { assertAllowed, get } from './net.mjs';
import { verifyLive, writePackage } from './package.mjs';
import { approvalCode } from './render.mjs';
import { buildPack, checkReview } from './review.mjs';
import { LANGS, appendLedger, blockedTerms, buildConfig, configFile, configProblems, listRuns, loadConfig, nextSlot, openRun, readJson, readLedger, readText, runDir, runName, setConfigField, skippedUrls, splitList, userPath, writeFile, writeJson } from './state.mjs';

const HELP = `ac-linkedin-publisher: artigo do blog -> pacote de post para o LinkedIn (quem publica é você)

  init --blog <url> [--sitemap <url>] [--allow-host a,b] [--lang pt] [--langs pt,en] [--keywords a,b]
       [--facts arq,arq] [--voice arq] [--blocked-terms-file arq] [--link-placement body|comment] [--force]
  config set|add <campo> <valor>  troca ou acrescenta (keywords, allowedHosts, factsFiles, blockedTermsFile...)
  doctor                          confere config, sitemap e arquivos
  discover [--lang pt|en] [--all] artigos do sitemap ainda sem post
  skip <url|run> [--undo]         dispensa um artigo do discover, ou traz de volta
  extract <url>                   baixa o artigo (ou --html <arquivo> --url <url>)
  brief <run> [--force]           brief.md e esqueleto do draft.json
  lint <run>                      todos os gates determinísticos
  review-pack <run>               markdown para o revisor isolado
  review-check <run>              valida review.json e decide
  preview <run>                   texto final e código de aprovação
  approve <run> [--code <8 hex>]  registra a aprovação (só com o código digitado pelo usuário)
  package <run>                   arquivos prontos para colar
  published <run> --url <url> [--final <arquivo>]
                                  registra o post que você publicou e o texto final, se mudou
  metrics <run> [--impressions N] [--reactions N] [--comments N] [--sessions N]
  report                          compara as variantes de link
  status                          runs e próximo comando

Todos aceitam --json. Atrás de proxy: NODE_USE_ENV_PROXY=1. Exit: 0 ok, 1 erro, 2 precisa de revisão, 3 bloqueado.`;

const ok = (text, data = {}) => ({ exit: EXIT.ok, text, ...data });
const LABEL = { blocker: 'BLOQUEIA', revision: 'REVISAR', warning: 'aviso' };
const showFindings = (findings) => findings.map((f) => `[${LABEL[f.severity]}] ${f.rule}: ${f.message}`).join('\n');

/** Lint + revisao no texto atual. Recalcula tudo: lint.json e so registro, ninguem confia nele. */
function gates(run, config, now) {
  const l = lint(run, config, now);
  const review = l.exit ? null : checkReview(run, l.hash, l.rendered);
  return { ...l, lintExit: l.exit, reviewExit: review?.exit ?? EXIT.revise, reasons: l.exit ? l.findings.filter((f) => f.severity !== 'warning').map((f) => `${f.rule}: ${f.message}`) : review.reasons };
}

async function askCode() {
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try { return await rl.question('Digite o código mostrado no preview para aprovar: '); } finally { rl.close(); }
}

const COMMANDS = {
  init: {
    options: { blog: 'string', sitemap: 'string', 'allow-host': 'string', lang: 'string', langs: 'string', keywords: 'string', facts: 'string', voice: 'string', 'blocked-terms-file': 'string', 'link-placement': 'string', force: 'boolean' },
    async run({ values: v }) {
      if (!v.blog) throw new LiError('informe --blog <url>');
      if (existsSync(configFile()) && !v.force) throw new LiError(`já existe ${configFile()}: edite o arquivo ou use --force`);
      const input = {
        blogUrl: v.blog, sitemapUrl: v.sitemap, defaultLang: v.lang, voiceFile: v.voice, blockedTermsFile: v['blocked-terms-file'], linkPlacement: v['link-placement'],
        ...(v.langs && { langs: splitList(v.langs) }), keywords: splitList(v.keywords), factsFiles: splitList(v.facts),
        ...(v['allow-host'] && URL.canParse(v.blog) && { allowedHosts: [...new Set([new URL(v.blog).hostname, ...splitList(v['allow-host'])])] }),
      };
      const config = buildConfig(Object.fromEntries(Object.entries(input).filter(([, x]) => x !== undefined)));
      const problems = configProblems(config);
      if (problems.length) throw new LiError(problems.join('; '));
      writeJson(configFile(), config);
      return ok(`config gravada em ${configFile()}. Próximo: doctor`, { config });
    },
  },
  config: {
    positional: 'livre',
    async run({ positionals: [action, field, ...value] }) {
      if (!['set', 'add'].includes(action) || !field || value.length !== 1) throw new LiError('use "config set <campo> <valor>" ou "config add <campo> <valor>" (listas separadas por vírgula)');
      const config = setConfigField(loadConfig(), field, value[0], action === 'add');
      const problems = configProblems(config);
      if (problems.length) throw new LiError(problems.join('; '));
      writeJson(configFile(), config);
      return ok(`${field}: ${JSON.stringify(config[field])}`, { field, value: config[field] });
    },
  },
  doctor: {
    async run({ fetchImpl }) {
      const config = loadConfig();
      const errors = [];
      const warnings = [];
      const attempt = async (label, fn) => { try { return await fn(); } catch (e) { errors.push(`${label}: ${e.message}`); return null; } };
      const entries = await attempt('sitemap', async () => readSitemap((await get(config.sitemapUrl, { allowedHosts: config.allowedHosts, fetchImpl })).body.toString('utf8'), config));
      if (entries && !entries.length) errors.push(`sitemap sem artigos com "${config.postPathPattern}" no caminho`);
      await attempt('factsFiles', () => loadFacts(config));
      if (config.voiceFile) await attempt('voiceFile', () => readText(userPath(config.voiceFile)));
      const terms = await attempt('blockedTermsFile', () => blockedTerms(config));
      await attempt('ledger', readLedger);
      if (!config.keywords.length) warnings.push('sem keywords');
      if (terms && !terms.length) warnings.push('sem termos vetados: liste empregadores e clientes que não podem aparecer');
      if (!config.factsFiles.length) warnings.push('sem factsFiles: o post não poderá contar experiência em primeira pessoa');
      const text = [...errors.map((e) => `[ERRO] ${e}`), ...warnings.map((w) => `[aviso] ${w}`), errors.length ? '' : `ok: ${entries.length} artigos no sitemap`].filter(Boolean).join('\n');
      return { exit: errors.length ? EXIT.error : EXIT.ok, text, errors, warnings };
    },
  },
  discover: {
    options: { lang: 'string', all: 'boolean' },
    async run({ values, fetchImpl }) {
      const config = loadConfig();
      if (values.lang && !LANGS.includes(values.lang)) throw new LiError(`--lang aceita ${LANGS.join(', ')}`);
      const found = await discover({ config, ledger: readLedger(), skipped: skippedUrls(), fetchImpl, lang: values.lang, all: values.all });
      const lines = found.articles.map((a) => `${a.lastmod.slice(0, 10) || 'sem data'}  ${a.title}\n${a.versions.map((v) => `    ${v.lang}  ${v.status.padEnd(9)}  ${v.url}`).join('\n')}`);
      for (const f of found.failures) lines.push(`[aviso] ${f.url}: ${f.error}`);
      if (found.truncated) lines.push('[aviso] há mais artigos; só os mais novos foram abertos');
      return ok(lines.join('\n') || 'nenhum artigo pendente', found);
    },
  },
  skip: {
    positional: 'url|run',
    options: { undo: 'boolean' },
    async run({ positionals: [target], values, now }) {
      if (!target) throw new LiError('informe a URL ou o run');
      const canonical = URL.canParse(target) ? canonicalKey(assertAllowed(target, loadConfig().allowedHosts).href) : openRun(target).source.canonical;
      const skipped = !values.undo;
      if (skippedUrls().has(canonical) !== skipped) appendLedger({ type: skipped ? 'skipped' : 'unskipped', at: now.toISOString(), canonical });
      return ok(`${skipped ? 'dispensado' : 'de volta ao discover'}: ${canonical}`, { canonical, skipped });
    },
  },
  extract: {
    positional: 'url?',
    options: { html: 'string', url: 'string' },
    async run({ values, positionals, fetchImpl, now }) {
      const config = loadConfig();
      const asked = values.url ?? positionals[0];
      if (!asked || Boolean(values.html) !== Boolean(values.url)) throw new LiError('use "extract <url>" ou "extract --html <arquivo> --url <url>"');
      assertAllowed(asked, config.allowedHosts);
      const page = values.html ? { url: asked, html: readText(userPath(values.html, process.cwd())) } : await get(asked, { allowedHosts: config.allowedHosts, fetchImpl }).then((r) => ({ url: r.url, html: r.body.toString('utf8') }));
      const source = extractArticle(page.html, page.url, now);
      if (!config.langs.includes(source.lang)) throw blocked(`idioma do artigo (${source.lang || 'ausente'}) fora de langs`);
      const name = runName(source.canonical, source.lang);
      const file = `${runDir(name)}/source.json`;
      if (existsSync(file) && readJson(file).canonical !== source.canonical) throw blocked(`o run ${name} já pertence a outro artigo`);
      writeJson(file, source);
      return ok(`run ${name}: ${source.blocks.length} blocos, ${source.facts.length} fatos, ${source.links.length} links. Próximo: brief ${name}`, { run: name, file, title: source.title, blocks: source.blocks.length, facts: source.facts.length });
    },
  },
  brief: {
    positional: 'run',
    options: { force: 'boolean' },
    async run({ values, run }) {
      const config = loadConfig();
      const ledger = readLedger();
      const { brief, draft } = buildBrief(run, config, ledger);
      writeFile(run.file('brief.md'), brief);
      const keep = existsSync(run.file('draft.json')) && !values.force;
      if (!keep) {
        writeJson(run.file('draft.json'), draft);
        // post novo a partir de um run ja publicado recomeca a revisao; antes disso as rodadas continuam contando
        if (ledger.filter((p) => p.run === run.name).at(-1)?.publishedAt) for (const f of ['review-log.json', 'review.json', 'approval.json', 'lint.json']) rmSync(run.file(f), { force: true });
      }
      return ok(`${run.file('brief.md')}\n${keep ? 'draft.json mantido (use --force para recomeçar)' : run.file('draft.json')}`, { brief: run.file('brief.md'), draft: run.file('draft.json'), draftKept: keep });
    },
  },
  lint: {
    positional: 'run',
    async run({ run, now }) {
      const r = lint(run, loadConfig(), now);
      writeJson(run.file('lint.json'), { hash: r.hash, exit: r.exit, at: now.toISOString(), findings: r.findings });
      const verdict = { [EXIT.ok]: `ok. Próximo: review-pack ${run.name}`, [EXIT.revise]: 'precisa de revisão', [EXIT.blocked]: 'bloqueado' }[r.exit];
      return { exit: r.exit, text: [showFindings(r.findings), verdict].filter(Boolean).join('\n'), findings: r.findings };
    },
  },
  'review-pack': {
    positional: 'run',
    async run({ run, now }) {
      const r = lint(run, loadConfig(), now);
      if (r.exit) return { exit: r.exit, text: `o lint ainda reprova:\n${showFindings(r.findings)}`, findings: r.findings };
      writeFile(run.file('review-pack.md'), buildPack(run, r.rendered, r.hash));
      return ok(`${run.file('review-pack.md')}\nEntregue só esse arquivo a um revisor de contexto limpo e salve a resposta em ${run.file('review.json')}`, { pack: run.file('review-pack.md'), review: run.file('review.json'), hash: r.hash });
    },
  },
  'review-check': {
    positional: 'run',
    async run({ run, now }) {
      const l = lint(run, loadConfig(), now);
      if (l.exit) return { exit: l.exit, text: `o lint reprova o texto atual:\n${showFindings(l.findings)}`, findings: l.findings };
      const r = checkReview(run, l.hash, l.rendered, { record: true, writeJson });
      const minor = (r.findings ?? []).map((f) => `[${f.severity}] ${f.criterion}: ${f.fix}`);
      return { ...r, text: [...r.reasons, ...minor, r.exit ? '' : `revisão aprovada. Próximo: preview ${run.name}`].filter(Boolean).join('\n') };
    },
  },
  preview: {
    positional: 'run',
    async run({ run, now }) {
      const g = gates(run, loadConfig(), now);
      if (!g.rendered) return { exit: g.exit, text: showFindings(g.findings), findings: g.findings };
      const { post, comment, altText } = g.rendered;
      const credited = g.attributed.map((a) => `"${a.text}"${a.evidence ? `\n    prova em ${a.evidence.factsFile}: "${a.evidence.quote}"` : '\n    registrada como escrita por você nesta conversa'}`);
      const code = approvalCode(g.hash);
      const ready = !g.lintExit && !g.reviewExit;
      const text = [`--- post (${post.length} caracteres)`, post, comment && `--- primeiro comentário\n${comment}`, `--- texto alternativo\n${altText || '(vazio)'}`, credited.length ? `--- atribuído a você (confira se é verdade)\n${credited.join('\n')}` : '--- nada foi atribuído a você como experiência', '---', showFindings(g.findings), ready ? `código de aprovação: ${code}` : `ainda não pode ser aprovado:\n${g.reasons.join('\n')}`].filter(Boolean).join('\n');
      return { exit: g.lintExit || g.reviewExit, text, ...g.rendered, attributed: g.attributed, ready, reasons: g.reasons, findings: g.findings, ...(ready && { code }) };
    },
  },
  approve: {
    positional: 'run',
    options: { code: 'string' },
    async run({ run, values, now, interactive, ask }) {
      const g = gates(run, loadConfig(), now);
      if (g.lintExit || g.reviewExit) return { exit: g.lintExit || g.reviewExit, text: `não dá para aprovar:\n${g.reasons.join('\n')}`, reasons: g.reasons };
      if (!values.code && !interactive) throw new LiError('sem terminal interativo: passe --code somente com o código que o usuário digitou');
      const typed = (values.code ?? (await ask())).trim().toLowerCase();
      if (typed !== approvalCode(g.hash)) throw blocked('código não confere com o texto atual: rode preview de novo');
      writeJson(run.file('approval.json'), { hash: g.hash, at: now.toISOString(), via: values.code ? 'code' : 'tty' });
      return ok(`aprovado. Próximo: package ${run.name}`, { hash: g.hash });
    },
  },
  package: {
    positional: 'run',
    async run({ run, now, fetchImpl }) {
      const config = loadConfig();
      const g = gates(run, config, now);
      if (g.lintExit || g.reviewExit) throw blocked(`texto atual não passa nos gates: ${g.reasons.join('; ')}`);
      if (run.read('approval.json')?.hash !== g.hash) throw blocked('sem aprovação para o texto atual (mudou depois de aprovado?): rode preview e approve');
      const live = await verifyLive(run.source, config, fetchImpl, now);
      const ledger = readLedger();
      const out = writePackage(run, g.rendered, live, nextSlot(ledger, config, now));
      const draft = run.read('draft.json');
      if (!ledger.some((p) => p.hash === g.hash)) {
        appendLedger({ type: 'prepared', at: now.toISOString(), run: run.name, hash: g.hash, canonical: run.source.canonical, lang: run.source.lang, angle: draft.angle, hookTemplate: draft.hookTemplate, hook: draft.chosenHook, linkPlacement: draft.linkPlacement, text: g.rendered.post });
      }
      return ok([`pacote em ${out.dir}: ${out.files.join(', ')}`, ...live.warnings.map((w) => `[aviso] ${w}`), 'Publique você mesmo e depois registre com "published".'].join('\n'), { ...out, warnings: live.warnings });
    },
  },
  published: {
    positional: 'run',
    options: { url: 'string', final: 'string' },
    async run({ run, values, now }) {
      const u = URL.canParse(values.url ?? '') ? new URL(values.url) : null;
      if (!u || u.protocol !== 'https:' || !/(^|\.)linkedin\.com$/.test(u.hostname) || !/^\/(posts|feed\/update)\/./.test(u.pathname)) throw new LiError('--url precisa ser o endereço https do post no linkedin.com');
      const last = readLedger().filter((p) => p.run === run.name).at(-1);
      if (!last) throw new LiError('esse run ainda não tem pacote preparado');
      if (last.publishedAt) throw new LiError(`já registrado em ${last.publishedAt}`);
      const url = u.origin + u.pathname;
      const final = values.final && readText(userPath(values.final, process.cwd())).replace(/\r\n?/g, '\n').trim();
      appendLedger({ type: 'published', at: now.toISOString(), run: run.name, hash: last.hash, url, ...(final && { final }) });
      return ok(`registrado: ${url}${final ? ' (com o texto final)' : ''}`, { url });
    },
  },
  metrics: {
    positional: 'run',
    options: { impressions: 'string', reactions: 'string', comments: 'string', sessions: 'string' },
    async run({ run, values, now }) {
      const metrics = Object.fromEntries(Object.entries(values).map(([k, v]) => {
        if (!/^\d+$/.test(v)) throw new LiError(`--${k} precisa ser um inteiro`);
        return [k, Number(v)];
      }));
      if (!Object.keys(metrics).length) throw new LiError('informe ao menos uma métrica');
      const last = readLedger().filter((p) => p.run === run.name && p.publishedAt).at(-1);
      if (!last) throw new LiError('esse run ainda não foi registrado como publicado');
      appendLedger({ type: 'metrics', at: now.toISOString(), run: run.name, hash: last.hash, metrics });
      return ok(`métricas gravadas: ${Object.entries(metrics).map(([k, v]) => `${k}=${v}`).join(', ')}`, { metrics });
    },
  },
  report: {
    async run() {
      const r = report(readLedger());
      const line = ([k, v]) => `${k.padEnd(8)} n=${v.n}  mediana de sessões: ${v.medianSessions ?? '-'}`;
      return ok(`${Object.entries(r.variants).map(line).join('\n')}\n${r.note}`, r);
    },
  },
  status: {
    async run({ now }) {
      const config = loadConfig();
      const ledger = readLedger();
      const skipped = skippedUrls();
      const runs = listRuns().map(openRun).filter((run) => !skipped.has(run.source.canonical)).map((r) => runStatus(r, ledger, (run) => gates(run, config, now)));
      return ok(runs.map((r) => `${r.run}\n    ${r.state}${r.next ? `  ->  ${r.next}` : ''}`).join('\n') || 'nenhum run: rode discover', { runs });
    },
  },
};

/** Roda um comando e devolve o exit code. `deps` existe para os testes trocarem rede, relogio e terminal. */
export async function main(argv, deps = {}) {
  const { fetchImpl = fetch, now = new Date(), print = console.log, interactive = Boolean(process.stdin.isTTY), ask = askCode } = deps;
  const json = argv.includes('--json');
  const [name, ...rest] = argv.filter((a) => a !== '--json');
  if (!name || name === '--help' || name === 'help') { print(HELP); return name ? EXIT.ok : EXIT.error; }
  let result;
  try {
    const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : null;
    if (!command) throw new LiError(`comando desconhecido: ${name} (veja --help)`);
    let parsed;
    try {
      parsed = parseArgs({ args: rest, allowPositionals: true, options: Object.fromEntries(Object.entries(command.options ?? {}).map(([k, type]) => [k, { type }])) });
    } catch (e) { throw new LiError(`argumentos inválidos em ${name} (veja --help): ${e.message}`); }
    if (command.positional !== 'livre' && parsed.positionals.length > (command.positional ? 1 : 0)) throw new LiError(`argumento a mais em ${name}`);
    const run = command.positional === 'run' ? openRun(parsed.positionals[0]) : null;
    result = await command.run({ ...parsed, run, fetchImpl, now, interactive, ask });
  } catch (e) {
    result = { exit: e instanceof LiError ? e.code : EXIT.error, text: `erro: ${e.message}`, error: e.message };
  }
  const { text, exit, ...data } = result;
  print(json ? JSON.stringify({ command: name, exit, ok: exit === EXIT.ok, ...data }, null, 2) : text);
  return exit;
}
