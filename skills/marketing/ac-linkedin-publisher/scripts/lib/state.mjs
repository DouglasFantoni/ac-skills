// Estado fora do repo: $LINKEDIN_PUBLISHER_HOME ou ~/.ac-linkedin (config, ledger, runs).
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { LiError } from './errors.mjs';
import { fold } from './text.mjs';

export const LANGS = ['pt', 'en'];
export const PLACEMENTS = ['body', 'comment'];

export const home = () => resolve(process.env.LINKEDIN_PUBLISHER_HOME || join(homedir(), '.ac-linkedin'));
/** Caminho da config: absoluto, ~/... ou relativo a pasta de estado. */
export const userPath = (p, base = home()) => (/^~(?:[\\/]|$)/.test(p) ? join(homedir(), p.slice(1)) : resolve(base, p));

export function readJson(file) {
  let raw;
  try { raw = readFileSync(file, 'utf8'); } catch (e) { throw new LiError(`não consegui ler ${file} (${e.code})`); }
  try { return JSON.parse(raw.replace(/^\uFEFF/, '')); } catch { throw new LiError(`JSON inválido: ${file}`); }
}

export function writeFile(file, content) {
  mkdirSync(resolve(file, '..'), { recursive: true, mode: 0o700 });
  writeFileSync(`${file}.tmp`, content);
  renameSync(`${file}.tmp`, file);
}
export const writeJson = (file, data) => writeFile(file, `${JSON.stringify(data, null, 2)}\n`);

const DEFAULTS = {
  blogUrl: '',
  sitemapUrl: '',
  postPathPattern: '/posts/',
  allowedHosts: [],
  defaultLang: 'pt',
  langs: ['pt', 'en'],
  utm: { source: 'linkedin', medium: 'social', campaign: '' },
  linkPlacement: 'body',
  keywords: [],
  blockedTerms: [],
  blockedTermsFile: '',
  jobSeekingAllowed: false,
  factsFiles: [],
  voiceFile: '',
  maxPostsPerWeek: 3,
  minHoursBetweenPosts: 20,
};

export const configFile = () => join(home(), 'config.json');

export function buildConfig(input) {
  const c = { ...DEFAULTS, ...input, utm: { ...DEFAULTS.utm, ...input.utm } };
  if (URL.canParse(c.blogUrl)) {
    c.sitemapUrl ||= new URL('/sitemap.xml', c.blogUrl).href;
    if (!c.allowedHosts.length) c.allowedHosts = [new URL(c.blogUrl).hostname];
  }
  return c;
}

export function configProblems(c) {
  const out = [];
  const https = (v) => URL.canParse(v) && new URL(v).protocol === 'https:';
  for (const k of Object.keys(c)) if (!(k in DEFAULTS)) out.push(`campo desconhecido: ${k}`);
  for (const k of ['blogUrl', 'sitemapUrl']) if (!https(c[k])) out.push(`${k} precisa ser https`);
  for (const k of ['allowedHosts', 'langs', 'keywords', 'blockedTerms', 'factsFiles']) if (!Array.isArray(c[k]) || c[k].some((x) => typeof x !== 'string' || !x.trim())) out.push(`${k} precisa ser lista de textos`);
  for (const k of ['postPathPattern', 'blockedTermsFile', 'voiceFile']) if (typeof c[k] !== 'string') out.push(`${k} precisa ser texto`);
  for (const k of ['source', 'medium', 'campaign']) if (typeof c.utm?.[k] !== 'string' || (k !== 'campaign' && !c.utm[k])) out.push(`utm.${k} inválido`);
  if (Array.isArray(c.langs) && (!c.langs.length || c.langs.some((l) => !LANGS.includes(l)))) out.push(`langs aceita ${LANGS.join(', ')}`);
  if (!LANGS.includes(c.defaultLang)) out.push(`defaultLang aceita ${LANGS.join(', ')}`);
  if (!PLACEMENTS.includes(c.linkPlacement)) out.push(`linkPlacement aceita ${PLACEMENTS.join(', ')}`);
  if (typeof c.jobSeekingAllowed !== 'boolean') out.push('jobSeekingAllowed precisa ser true ou false');
  for (const k of ['maxPostsPerWeek', 'minHoursBetweenPosts']) if (!(Number.isFinite(c[k]) && c[k] >= 0)) out.push(`${k} precisa ser número`);
  return out;
}

export function loadConfig() {
  if (!existsSync(configFile())) throw new LiError(`sem configuração em ${configFile()}: rode "init --blog <url>"`);
  const c = buildConfig(readJson(configFile()));
  const problems = configProblems(c);
  if (problems.length) throw new LiError(`config.json inválido: ${problems.join('; ')}`);
  return c;
}

/** Texto da linha de comando -> valor do campo. `add` acrescenta em campo de lista. */
export function setConfigField(config, field, text, add) {
  const current = DEFAULTS[field];
  if (current === undefined || (typeof current === 'object' && !Array.isArray(current))) throw new LiError(`campo desconhecido: ${field}`);
  if (Array.isArray(current)) return { ...config, [field]: [...new Set([...(add ? config[field] : []), ...splitList(text)])] };
  if (add) throw new LiError(`${field} não é lista: use "config set"`);
  return { ...config, [field]: typeof current === 'number' ? Number(text) : typeof current === 'boolean' ? { true: true, false: false }[text] : text };
}
export const splitList = (v) => (v ?? '').split(',').map((x) => x.trim()).filter(Boolean);

/** Termos vetados da config e do arquivo (um por linha, # comenta). */
export function blockedTerms(config) {
  const fromFile = config.blockedTermsFile ? readText(userPath(config.blockedTermsFile)).split(/\r?\n/) : [];
  return [...config.blockedTerms, ...fromFile].map((t) => t.trim()).filter((t) => t && !t.startsWith('#') && /[\p{L}\p{N}]/u.test(t));
}

export function readText(file) {
  try { return readFileSync(file, 'utf8').replace(/^\uFEFF/, ''); } catch (e) { throw new LiError(`não consegui ler ${file} (${e.code})`); }
}

// --- runs -----------------------------------------------------------------

export function runName(url, lang) {
  let last = new URL(url).pathname.split('/').filter(Boolean).at(-1) ?? 'artigo';
  try { last = decodeURIComponent(last); } catch { /* fica como veio */ }
  const slug = fold(last).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100) || 'artigo';
  return `${slug}--${lang}`;
}
const runsDir = () => join(home(), 'runs');

export function runDir(name) {
  // valida o formato: o nome vira caminho no disco
  if (!/^[a-z0-9-]+--[a-z]{2}$/.test(name ?? '')) throw new LiError(`run inválido: ${name ?? '(vazio)'} (use o nome mostrado por extract ou status)`);
  return join(runsDir(), name);
}
export const listRuns = () => (existsSync(runsDir()) ? readdirSync(runsDir()).filter((n) => existsSync(join(runsDir(), n, 'source.json'))).sort() : []);

export function openRun(name) {
  const dir = runDir(name);
  if (!existsSync(join(dir, 'source.json'))) throw new LiError(`run sem source.json: ${name} (rode "extract")`);
  const file = (f) => join(dir, f);
  const read = (f) => (existsSync(file(f)) ? readJson(file(f)) : null);
  return { name, dir, file, read, source: read('source.json') };
}

// --- ledger ---------------------------------------------------------------

const ledgerFile = () => join(home(), 'ledger.jsonl');

export function appendLedger(event) {
  mkdirSync(home(), { recursive: true, mode: 0o700 });
  appendFileSync(ledgerFile(), `${JSON.stringify(event)}\n`);
}

function ledgerEvents() {
  if (!existsSync(ledgerFile())) return [];
  return readFileSync(ledgerFile(), 'utf8').split('\n').flatMap((line, i) => {
    if (!line.trim()) return [];
    try { return [JSON.parse(line)]; } catch { throw new LiError(`ledger.jsonl corrompido na linha ${i + 1}`); }
  });
}
/** URLs canonicas que o usuario dispensou e nao trouxe de volta. */
export function skippedUrls() {
  const out = new Set();
  for (const e of ledgerEvents()) {
    if (e.type === 'skipped') out.add(e.canonical);
    else if (e.type === 'unskipped') out.delete(e.canonical);
  }
  return out;
}

/** Um registro por texto preparado, com publicacao e metricas dobradas dentro. Ordem de preparo. */
export function readLedger() {
  const posts = new Map();
  for (const e of ledgerEvents()) {
    if (e.type === 'prepared') posts.set(e.hash, { ...e, preparedAt: e.at });
    else if (e.type === 'published' && posts.has(e.hash)) Object.assign(posts.get(e.hash), { publishedAt: e.at, postUrl: e.url, final: e.final });
    else if (e.type === 'metrics' && posts.has(e.hash)) posts.get(e.hash).metrics = { ...posts.get(e.hash).metrics, ...e.metrics };
  }
  return [...posts.values()];
}
export const publishedPosts = (ledger) => ledger.filter((p) => p.publishedAt).sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));

/** Quando o proximo post respeita a cadencia; null se ja pode. */
export function nextSlot(ledger, config, now = new Date()) {
  const HOUR = 3_600_000;
  const times = publishedPosts(ledger).map((p) => Date.parse(p.publishedAt));
  let next = 0;
  if (times.length) next = times.at(-1) + config.minHoursBetweenPosts * HOUR;
  if (config.maxPostsPerWeek && times.length >= config.maxPostsPerWeek) next = Math.max(next, times.at(-config.maxPostsPerWeek) + 7 * 24 * HOUR);
  return next > now.getTime() ? new Date(next) : null;
}
