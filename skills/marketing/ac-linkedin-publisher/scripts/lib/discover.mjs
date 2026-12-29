// sitemap -> artigos ainda sem post, com as traducoes agrupadas.
import { LiError } from './errors.mjs';
import { canonicalKey, langOf, readMeta } from './extract.mjs';
import { decode, parseHtml } from './html.mjs';
import { get } from './net.mjs';

const MAX_PAGES = 30;

/** [{key, lastmod}] dos artigos, mais novos primeiro. lastmod so ordena; a identidade e a URL. */
export function readSitemap(xml, config) {
  if (/<sitemapindex[\s>]/i.test(xml)) throw new LiError('o sitemap é um índice: aponte sitemapUrl para o sitemap dos artigos');
  const entries = new Map();
  for (const [, body] of xml.matchAll(/<url>([\s\S]*?)<\/url>/gi)) {
    const loc = decode(body.match(/<loc>\s*([^<]+?)\s*<\/loc>/i)?.[1] ?? '');
    if (!URL.canParse(loc)) continue;
    const u = new URL(loc);
    if (!config.allowedHosts.includes(u.hostname) || !u.pathname.includes(config.postPathPattern)) continue;
    entries.set(canonicalKey(loc), body.match(/<lastmod>\s*([^<]+?)\s*<\/lastmod>/i)?.[1] ?? '');
  }
  return [...entries].map(([key, lastmod]) => ({ key, lastmod })).sort((a, b) => b.lastmod.localeCompare(a.lastmod));
}

export async function discover({ config, ledger, skipped, fetchImpl, lang, all }) {
  const opts = { allowedHosts: config.allowedHosts, fetchImpl };
  const entries = readSitemap((await get(config.sitemapUrl, opts)).body.toString('utf8'), config);
  const known = new Set(entries.map((e) => e.key));
  const status = (key) => {
    const posts = ledger.filter((p) => p.canonical === key);
    return posts.some((p) => p.publishedAt) ? 'published' : posts.length ? 'prepared' : skipped.has(key) ? 'skipped' : 'pending';
  };
  const wanted = all ? entries : entries.filter((e) => status(e.key) === 'pending');
  const seen = new Set();
  const articles = [];
  const failures = [];
  let fetched = 0;
  for (const { key, lastmod } of wanted) {
    if (seen.has(key) || fetched >= MAX_PAGES) continue;
    fetched++;
    let meta;
    try {
      meta = readMeta(parseHtml((await get(key, opts)).body.toString('utf8')));
    } catch (e) { failures.push({ url: key, error: e.message }); continue; }
    const versions = new Map([[key, langOf(meta.lang)]]);
    for (const a of meta.alternates) if (URL.canParse(a.url) && known.has(canonicalKey(a.url))) versions.set(canonicalKey(a.url), langOf(a.lang));
    for (const k of versions.keys()) seen.add(k);
    const list = [...versions].map(([url, l]) => ({ lang: l, url, status: status(url) })).filter((v) => config.langs.includes(v.lang) && (!lang || v.lang === lang));
    if (list.length && (all || list.some((v) => v.status === 'pending'))) articles.push({ title: meta.title, lastmod, versions: list });
  }
  return { articles, failures, truncated: wanted.some((e) => !seen.has(e.key) && !failures.some((f) => f.url === e.key)) };
}
