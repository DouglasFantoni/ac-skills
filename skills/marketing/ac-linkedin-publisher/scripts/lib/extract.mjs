// HTML do artigo -> source.json: blocos com id, links, fatos e hash. Falha fechada se nao for artigo publicado.
import { blocked } from './errors.mjs';
import { findAll, parseHtml, textOf } from './html.mjs';
import { parseNumbers } from './numbers.mjs';
import { clean, fold, norm, properNames, sentences, sha256 } from './text.mjs';

const ARTICLE_TYPES = new Set(['BlogPosting', 'Article', 'NewsArticle', 'TechArticle']);
const SKIP = new Set('script style noscript template button nav svg form aside time iframe video audio'.split(' '));
const CONTAINERS = new Set('p div section blockquote figure figcaption header footer main article dl dt dd details summary ul ol table thead tbody tfoot'.split(' '));
// texto que o leitor nao ve nao pode virar fato
const isHidden = ({ hidden, style, class: cls, 'aria-hidden': aria }) => hidden !== undefined || aria === 'true' || /display:none|visibility:hidden|font-size:0(?![.\d])|opacity:0(?![.\d])/i.test((style ?? '').replace(/\s+/g, '')) || /(?:^|\s)(?:sr-only|visually-hidden)(?:\s|$)/.test(cls ?? '');

export const langOf = (tag) => String(tag ?? '').toLowerCase().split('-')[0];

/** Identidade do artigo: sem query, hash nem barra final. */
export function canonicalKey(url) {
  const u = new URL(url);
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
}

/** Metadados do head, usados por extract, discover e package. */
export function readMeta(root) {
  const metas = findAll(root, (n) => n.tag === 'meta');
  const links = findAll(root, (n) => n.tag === 'link');
  const meta = (key) => clean(metas.find((n) => (n.attrs.property ?? n.attrs.name) === key)?.attrs.content || '') || null;
  const ld = findAll(root, (n) => n.tag === 'script' && n.attrs.type === 'application/ld+json').flatMap((n) => {
    try {
      const data = JSON.parse(textOf(n));
      return Array.isArray(data) ? data : data?.['@graph'] ?? [data];
    } catch { return []; }
  });
  const posting = ld.find((d) => [d?.['@type']].flat().some((t) => ARTICLE_TYPES.has(t)));
  const author = [posting?.author].flat()[0];
  return {
    canonical: links.find((n) => n.attrs.rel === 'canonical')?.attrs.href ?? null,
    lang: findAll(root, (n) => n.tag === 'html')[0]?.attrs.lang ?? posting?.inLanguage ?? null,
    // uma linha so: titulo com quebra poderia forjar uma secao no brief
    title: clean(String(posting?.headline ?? meta('og:title') ?? '')),
    description: clean(String(posting?.description ?? meta('description') ?? '')),
    published: posting?.datePublished ?? meta('article:published_time'),
    tags: metas.filter((n) => n.attrs.property === 'article:tag').map((n) => clean(n.attrs.content ?? '')),
    ogTitle: meta('og:title'),
    ogImage: meta('og:image'),
    ogImageAlt: meta('og:image:alt'),
    alternates: links.filter((n) => n.attrs.rel === 'alternate' && n.attrs.hreflang && n.attrs.hreflang !== 'x-default').map((n) => ({ lang: n.attrs.hreflang, url: n.attrs.href })),
    author: clean(String((typeof author === 'string' ? author : author?.name) ?? meta('author') ?? '')),
    isArticle: Boolean(posting) || meta('og:type') === 'article',
    noindex: /noindex/i.test(meta('robots') ?? ''),
  };
}

/** Percorre o <article> em ordem e devolve blocos e links. Texto solto em div tambem vira paragrafo. */
function readBlocks(article, meta) {
  const blocks = [];
  const links = [];
  let text = '';
  let pending = []; // links do bloco em construcao
  const tags = new Set(meta.tags.map(fold));

  const add = (type, value) => {
    const id = `b${blocks.length + 1}`;
    blocks.push({ id, type, text: value });
    for (const l of pending) links.push({ ...l, block: id });
    pending = [];
  };
  const flush = (type) => {
    const value = clean(text);
    text = '';
    const onlyLinks = type === 'loose' && value === clean(pending.map((l) => l.text).join(' '));
    if (!value || onlyLinks || (type === 'li' && tags.has(fold(value)))) { pending = []; return; }
    add(type === 'loose' ? 'p' : type, value);
  };
  const visit = (node, type) => {
    if (typeof node === 'string') { text += node; return; }
    const { tag, attrs, children } = node;
    if (SKIP.has(tag) || isHidden(attrs)) return;
    if (tag === 'br') { text += ' '; return; }
    if (tag === 'pre') {
      flush(type);
      add('code', textOf(node).replace(/\r\n/g, '\n').trimEnd());
    } else if (tag === 'tr') {
      flush(type);
      const cells = children.filter((c) => c.tag === 'td' || c.tag === 'th');
      for (const c of cells) for (const a of findAll(c, (n) => n.tag === 'a')) addLink(a);
      add('row', cells.map((c) => clean(textOf(c))).join(' | '));
    } else if (/^h[1-6]$/.test(tag) || tag === 'li' || CONTAINERS.has(tag)) {
      flush(type);
      const own = /^h/.test(tag) && tag !== 'header' ? tag : tag === 'li' || type === 'li' ? 'li' : tag === 'div' || tag === 'section' || tag === 'article' ? 'loose' : 'p';
      for (const c of children) visit(c, own);
      flush(own);
    } else {
      if (tag === 'a') addLink(node);
      for (const c of children) visit(c, type);
    }
  };
  const addLink = (a) => { if (/^https?:/i.test(a.attrs.href ?? '')) pending.push({ url: a.attrs.href, text: clean(textOf(a)) }); };
  visit(article, 'loose');
  return { blocks, links };
}

/** Fatos do texto do artigo. `sources` diz de quem e o dado: links do bloco e a primeira frase dele que cita alguem. */
export function readFacts({ title, description, blocks, links, lang }) {
  const facts = [];
  const head = [title, description].map((text) => ({ id: 'meta', type: 'p', text }));
  for (const b of [...blocks, ...head]) {
    if (b.type === 'code') continue;
    const parts = b.type === 'row' ? [b.text] : sentences(b.text);
    // sigla (PRs, CI, IA) nao e fonte
    const named = parts.map((s) => properNames(s).filter((n) => !/^\p{Lu}{2,}s?$/u.test(n))).find((n) => n.length) ?? [];
    const sources = [...new Set([...links.filter((l) => l.block === b.id).map((l) => l.text), ...named])];
    for (const s of parts) {
      for (const { index, length, ...n } of parseNumbers(s, lang)) facts.push({ id: `f${facts.length + 1}`, ...n, block: b.id, sentence: s, attributed: sources.length > 0, sources });
    }
  }
  return facts;
}

/** Versao do texto extraido. O lint recalcula para notar source.json editado. */
export const sourceHash = ({ title, description, published, blocks }) => sha256([title, description, published, ...blocks.map((b) => `${b.id} ${b.type} ${norm(b.text)}`)].join('\n'));

/** Monta source.json. `url` e o endereco pedido; o canonical da pagina tem de bater com ele. */
export function extractArticle(html, url, now = new Date()) {
  const root = parseHtml(html);
  const meta = readMeta(root);
  if (!meta.isArticle) throw blocked('a página não é um artigo (sem JSON-LD de artigo nem og:type=article)');
  if (!meta.canonical) throw blocked('artigo sem link canonical');
  if (canonicalKey(new URL(meta.canonical, url).href) !== canonicalKey(url)) throw blocked(`canonical diferente da URL pedida: ${meta.canonical}`);
  if (meta.noindex) throw blocked('artigo com noindex: parece rascunho');
  if (!meta.published || !(new Date(meta.published) <= now)) throw blocked('artigo sem data de publicação válida no passado: parece rascunho');
  const article = findAll(root, (n) => n.tag === 'article')[0];
  if (!article) throw blocked('página sem <article>');
  if (!/<\/article\s*>/i.test(html)) throw blocked('página cortada: <article> não termina');
  const { blocks, links } = readBlocks(article, meta);
  if (!blocks.some((b) => b.type === 'p')) throw blocked('artigo sem texto');
  const lang = langOf(meta.lang);
  const { isArticle, noindex, ...rest } = meta;
  const source = {
    ...rest,
    canonical: canonicalKey(url),
    lang,
    ogImage: meta.ogImage && new URL(meta.ogImage, url).href,
    blocks,
    links,
  };
  return { ...source, facts: readFacts(source), sha256: sourceHash(source) };
}
