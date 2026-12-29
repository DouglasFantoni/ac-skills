// Gates deterministicos. Cada chave de GATES e uma regra de data/rules.json; a funcao devolve as mensagens de falha.
import { HOOKS, LEXICON, RULES, lexiconHits } from './data.mjs';
import { EXIT } from './errors.mjs';
import { evidenceHolds, loadFacts } from './facts.mjs';
import { parseNumbers, sameNumber } from './numbers.mjs';
import { LINK_TOKEN, draftProblems, render } from './render.mjs';
import { blockedTerms, nextSlot, publishedPosts, readLedger } from './state.mjs';
import { clip, fold, maskTerm, norm, overlap, paragraphs, properNames, quotedSpans, sentences, shingles, termRe, words } from './text.mjs';

const PLACEHOLDER = {
  any: /\{\{(?!LINK\}\})[^}\n]*\}\}|\[(?:my take|your|seu|sua|insira|insert|placeholder|todo|tbd|xx+)\b[^\]\n]*\]|\b(?:FIXME|TBD)\b/giu,
  en: /\bTODO\b/g,
  pt: /\bTODO\b(?=\s*(?:[:(]|$))|^TODO\b(?=\s\p{Ll})/gmu, // "TODO" tambem e palavra em portugues
};
const HOOK_SLOTS = HOOKS.flatMap((h) => Object.values(h.pattern)).flatMap((p) => p.match(/\{[^}]+\}/g) ?? []);
const RAW_URL = /https?:\/\/\S+|\bwww\.\S+|(?<![\w@])(?:[\w-]+\.)+(?:com|org|net|io|dev|br|app|ai|co|me|in)\/[\w-]\S*/gi;
const MARKDOWN = [/```/g, /^#{1,6}\s\S.*$/gm, /\*\*(?=[^\s*])[^*\n]*(?<=[^\s*])\*\*/g, /\[[^\]\n]+\]\([^)\n]+\)/g];
const PICTO = '\\p{Extended_Pictographic}';
const INVISIBLE = new RegExp(`[\\u00AD\\u200B\\u200C\\u200E\\u200F\\u202A-\\u202E\\u2060-\\u2069\\uFEFF\\u{E0000}-\\u{E007F}]|(?<!${PICTO}[\\uFE0F\\u{1F3FB}-\\u{1F3FF}]?)\\u200D|\\u200D(?!${PICTO})`, 'gu');

const hits = (text, re) => [...text.matchAll(re)].map((m) => m[0]);
const isDated = (n) => n.kind === 'date' || n.kind === 'year';
const similarity = (a, b, n) => {
  const [x, y] = [shingles(words(a), n), shingles(words(b), n)];
  const min = Math.min(x.size, y.size);
  return min ? [...x].filter((s) => y.has(s)).length / min : 0;
};

const GATES = {
  'length-max': ({ post }, r) => (post.length > r.max ? [`${post.length} caracteres (máximo ${r.max})`] : []), // UTF-16 nunca conta menos que code points
  placeholder: ({ prose, altText, lang }) => {
    const text = `${prose}\n${altText}`;
    return [...hits(text, PLACEHOLDER.any), ...hits(text, PLACEHOLDER[lang]), ...HOOK_SLOTS.filter((s) => text.includes(s))].map((h) => `placeholder aberto: ${h}`);
  },
  'model-residue': ({ prose, altText }) => lexiconHits('residue', `${prose}\n${altText}`).map((h) => `resíduo de modelo: "${h}"`),
  'number-without-source': ({ numbers }) =>
    numbers.filter((n) => !n.word && !n.origin).map((n) => `número sem origem no artigo: ${n.raw} (em "${clip(n.sentence)}"). Use o valor e a unidade do artigo, ou prove com claim author`),
  'number-word': ({ numbers }) => numbers.filter((n) => n.word && !n.origin).map((n) => `número por extenso sem origem no artigo: "${n.raw}" (em "${clip(n.sentence)}")`),
  'quote-not-literal': ({ prose, corpus }, r) =>
    quotedSpans(prose)
      .map((q) => q.replace(/[.,;:!?…]+$/, ''))
      .filter((q) => words(q).length >= r.minWords && !corpus.includes(q.toLowerCase()))
      .map((q) => `citação que não está na fonte: "${clip(q)}" (se não é citação, tire as aspas)`),
  'claim-evidence': ({ draft, holds }) =>
    draft.claims.filter((c) => c.kind !== 'opinion' && !holds(c)).map((c) => `claim ${c.kind} sem citação literal verificável: "${clip(c.text)}" (${c.kind === 'article' ? 'evidence.block + quote' : 'evidence.factsFile + quote, ou authorLine do usuário'})`),
  'invented-experience': ({ prose, authorTexts }) =>
    sentences(prose).flatMap((s) =>
      lexiconHits('experience', s)
        .filter((h) => !authorTexts.some((t) => fold(t).includes(h) && (fold(s).includes(fold(t)) || fold(t).includes(fold(s)))))
        .map((h) => `experiência em primeira pessoa sem prova: "${h}" (em "${clip(s)}")`),
    ),
  'blocked-term': ({ post, comment, altText, terms }) => terms.filter((t) => termRe(t).test(fold(`${post}\n${comment}\n${altText}`))).map((t) => `termo vetado: ${maskTerm(t)}`),
  'job-seeking': ({ prose, config }) => (config.jobSeekingAllowed ? [] : lexiconHits('jobSeeking', prose).map((h) => `revela busca de emprego: "${h}"`)),
  'engagement-bait': ({ prose }) => sentences(prose).flatMap((s) => lexiconHits('bait', s).map((h) => `isca de engajamento: "${h}"`)),
  'fake-bold': ({ post, altText }) => (/[\u{1D400}-\u{1D7FF}]/u.test(post + altText) ? ['negrito/itálico Unicode falso: ilegível para leitor de tela e busca'] : []),
  'raw-markdown': ({ prose }) => MARKDOWN.flatMap((re) => hits(prose, re)).map((h) => `Markdown não renderiza no LinkedIn: ${clip(h, 40)}`),
  'invisible-char': ({ post, altText }) => hits(post + altText, INVISIBLE).map((c) => `caractere invisível U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`),
  link: ({ draft }) => {
    const out = hits(`${draft.chosenHook}\n${draft.body}\n${draft.altText}`, RAW_URL).map((u) => `URL digitada no texto: ${clip(u, 60)} (use só ${LINK_TOKEN})`);
    const count = draft.body.split(LINK_TOKEN).length - 1;
    const expected = draft.linkPlacement === 'body' ? 1 : 0;
    if (count !== expected) out.push(`linkPlacement ${draft.linkPlacement} pede ${LINK_TOKEN} ${expected} vez(es) no body; achei ${count}`);
    if (draft.chosenHook.includes(LINK_TOKEN)) out.push(`${LINK_TOKEN} não pode ficar no gancho`);
    return out;
  },
  'duplicate-post': ({ prose, draft, sameArticle }, r) =>
    sameArticle
      .filter((p) => fold(p.angle) === fold(draft.angle) || overlap(p.angle, draft.angle) >= r.angleOverlap || similarity(p.text, prose, RULES['similar-post'].shingle) >= r.textOverlap)
      .map((p) => `mesmo artigo, idioma e ângulo já publicados em ${p.publishedAt.slice(0, 10)}`),
  'copied-from-blog': ({ prose, source }, r) => {
    const article = new Set(source.blocks.flatMap((b) => [...shingles(words(b.text), r.words)]));
    const copied = norm(prose).split(/"[^"]*"/).flatMap((part) => [...shingles(words(part), r.words)]).filter((s) => article.has(s));
    return copied.length ? [`${r.words}+ palavras seguidas iguais ao artigo, fora de aspas: "${clip(copied[0])}"`] : [];
  },
  'hooks-count': ({ draft }, r) => (draft.hooks.filter((h) => h.trim()).length !== r.count ? [`são ${r.count} ganchos; há ${draft.hooks.filter((h) => h.trim()).length}`] : []),
  'hooks-overlap': ({ draft }, r) =>
    draft.hooks.flatMap((a, i) => draft.hooks.slice(i + 1).map((b, j) => [i + 1, i + j + 2, fold(a) === fold(b) ? 1 : overlap(a, b)])).filter(([, , o]) => o > r.max).map(([i, j, o]) => `ganchos ${i} e ${j} repetem a mesma ideia (${Math.round(o * 100)}% das palavras)`),
  'hook-first-line': ({ draft }) => {
    const out = [];
    if (!draft.hooks.some((h) => norm(h) === norm(draft.chosenHook))) out.push('chosenHook não é um dos hooks');
    if (/\n/.test(draft.chosenHook.trim())) out.push('chosenHook precisa caber em uma linha');
    if (norm(draft.body).startsWith(norm(draft.chosenHook))) out.push('o body repete o gancho (o script já o coloca na primeira linha)');
    return out;
  },
  'language-mismatch': ({ prose, lang }, r) => {
    const count = (l) => words(prose).filter((w) => LEXICON[l].stopwords.has(w)).length;
    const [own, other] = [count(lang), count(lang === 'pt' ? 'en' : 'pt')];
    return own + other >= r.minWords && other >= own ? [`o texto não parece estar em ${lang}`] : [];
  },
  'hook-length': ({ draft }, r) => {
    const first = sentences(draft.chosenHook)[0] ?? '';
    return first.length > r.max ? [`primeira frase com ${first.length} caracteres: não fecha antes do "ver mais" (~${r.max})`] : [];
  },
  'length-target': ({ post }, r) => (post.length < r.min || post.length > r.max ? [`${post.length} caracteres (alvo ${r.min} a ${r.max})`] : []),
  'hashtags-max': ({ prose }, r) => {
    const n = hits(prose, /(?<![\p{L}\p{N}])#[\p{L}\p{N}_]+/gu).length;
    return n > r.max ? [`${n} hashtags (máximo ${r.max})`] : [];
  },
  'opening-question': ({ draft }) => (draft.chosenHook.includes('?') ? ['o gancho é uma pergunta'] : []),
  'generic-opening': ({ draft }) => lexiconHits('genericOpening', draft.chosenHook).map((h) => `abertura genérica: "${h}"`),
  'ai-voice': ({ prose, lang }, r) =>
    paragraphs(prose).flatMap((p) => {
      const found = lexiconHits('aiVoice', p, [lang]);
      return found.length >= r.perParagraph ? [`${found.length} vícios de IA no mesmo parágrafo: ${found.map((f) => `"${clip(f, 30)}"`).join(', ')}`] : [];
    }),
  specificity: ({ prose, numbers }) => (numbers.length || properNames(prose).length ? [] : ['nenhum número nem nome próprio: o post está abstrato']),
  emojis: ({ post }, r) => {
    const n = hits(post, /\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F/gu).length;
    return n > r.max ? [`${n} emojis (máximo ${r.max})`] : [];
  },
  'all-caps': ({ prose }, r) => prose.split('\n').filter((l) => (l.match(/\p{L}/gu) ?? []).length > r.maxLetters && l === l.toUpperCase()).map((l) => `linha em caixa alta: "${clip(l, 40)}"`),
  'long-paragraph': ({ prose }, r) => paragraphs(prose).filter((p) => p.length > r.max).map((p) => `parágrafo com ${p.length} caracteres: "${clip(p, 40)}"`),
  'loose-lines': ({ prose }, r) => {
    let run = 0;
    let longest = 0;
    for (const line of prose.split('\n').filter((l) => l.trim())) {
      run = /^\s*(?:[-•*→✓#]|\d+[.)])/u.test(line) || sentences(line).length > 1 ? 0 : run + 1;
      longest = Math.max(longest, run);
    }
    return longest > r.max ? [`${longest} linhas seguidas de uma frase só: agrupe em parágrafos`] : [];
  },
  dash: ({ prose }, r) => {
    const n = hits(prose, /\u2014|\s\u2013\s/g).length;
    return n > r.max ? [`${n} travessão(ões): prefira ponto, vírgula ou dois-pontos`] : [];
  },
  attribution: ({ numbers, prose }) => {
    const parts = paragraphs(prose);
    return numbers
      .filter((n) => !n.word && !isDated(n) && n.origin?.attributed)
      .filter((n) => {
        const near = parts.slice(Math.max(0, n.part - 1), n.part + 2).join('\n');
        return !lexiconHits('attribution', near).length && !n.origin.sources.some((s) => fold(s) && termRe(s).test(fold(near)));
      })
      .map((n) => `${n.raw} vem de terceiro no artigo; diga de quem é o dado`);
  },
  keywords: ({ prose, config }, r) => {
    if (!config.keywords.length) return [];
    const counts = config.keywords.map((k) => [k, hits(fold(prose), termRe(k)).length]).filter(([, n]) => n);
    if (!counts.length) return ['nenhuma keyword configurada aparece no post'];
    const out = counts.filter(([, n]) => n > r.maxRepeats).map(([k, n]) => `"${k}" repetida ${n} vezes`);
    if (counts.length > r.maxTerms) out.push(`${counts.length} keywords no mesmo post (máximo ${r.maxTerms})`);
    return out;
  },
  'author-line': ({ draft, prose }) => {
    if (!draft.authorLine.trim() || draft.authorLineSource !== 'user') return ['sem frase do próprio autor (authorLine com authorLineSource "user")'];
    return norm(prose).includes(norm(draft.authorLine)) ? [] : ['a frase do autor (authorLine) não está no post'];
  },
  'alt-text': ({ altText }) => (altText ? [] : ['altText vazio: descreva a imagem']),
  'preview-tags': ({ source, config }) => {
    const out = ['ogTitle', 'ogImage'].filter((k) => !source[k]).map((k) => `artigo sem ${k}`);
    if (source.ogImage && !config.allowedHosts.includes(new URL(source.ogImage).hostname)) out.push(`host da imagem fora de allowedHosts: ${new URL(source.ogImage).hostname} (o package vai recusar)`);
    return out;
  },
  'similar-post': ({ prose, published }, r) => published.filter((p) => similarity(p.text, prose, r.shingle) >= r.max).map((p) => `texto muito parecido com o post de ${p.publishedAt.slice(0, 10)}`),
  'repeated-hook': ({ draft, published }, r) =>
    published.slice(-r.last).some((p) => (draft.hookTemplate && p.hookTemplate === draft.hookTemplate) || fold(p.hook) === fold(draft.chosenHook)) ? [`gancho já usado nos últimos ${r.last} posts`] : [],
  cadence: ({ ledger, config, now }) => {
    const next = nextSlot(ledger, config, now);
    return next ? [`pela cadência configurada, publique só depois de ${next.toISOString().slice(0, 16)}Z`] : [];
  },
};

function buildContext(run, draft, config, now) {
  const { source } = run;
  const rendered = render(draft, source, config, run.name);
  const facts = loadFacts(config);
  const ledger = readLedger();
  const published = publishedPosts(ledger);
  const userLine = draft.authorLineSource === 'user' ? draft.authorLine.trim() : '';
  const holds = (c) => (c.kind === 'article' ? Boolean(c.evidence?.block) && evidenceHolds(c.evidence, source, facts) : (userLine && norm(userLine).includes(norm(c.text))) || (!c.evidence?.block && evidenceHolds(c.evidence, source, facts)));
  const authorClaims = draft.claims.filter((c) => c.kind === 'author' && holds(c));
  // do autor so valem a frase que ele digitou e as citacoes conferidas nos factsFiles, nao o arquivo inteiro
  const quotes = authorClaims.map((c) => c.evidence?.quote ?? '');
  const lang = source.lang;
  const known = [...source.facts, ...parseNumbers([source.title, source.description, userLine].join('\n'), lang), ...['pt', 'en'].flatMap((l) => parseNumbers(quotes.join('\n'), l))];
  if (source.published) known.push({ kind: 'date', value: source.published.slice(0, 10) });
  const numbers = paragraphs(rendered.prose).flatMap((paragraph, part) => parseNumbers(paragraph, lang).map((n) => ({ ...n, part, sentence: sentences(paragraph).find((s) => s.includes(n.raw)) ?? paragraph, origin: known.find((f) => sameNumber(n, f)) })));
  return {
    ...rendered, draft, source, config, ledger, published, lang, now, holds, numbers,
    terms: blockedTerms(config),
    authorTexts: [userLine, ...authorClaims.map((c) => c.text)].filter((t) => words(t).length >= 3),
    corpus: norm([source.title, source.description, ...source.blocks.map((b) => b.text), userLine, ...quotes].join('\n')).toLowerCase(),
    sameArticle: published.filter((p) => p.canonical === source.canonical && p.lang === lang),
  };
}

/** {hash, exit, findings, rendered}. Nao grava nada. */
export function lint(run, config, now = new Date()) {
  const draft = run.read('draft.json');
  const shape = draft ? draftProblems(draft, run.source) : ['sem draft.json: rode "brief"'];
  if (shape.length) return { hash: null, exit: EXIT.revise, findings: shape.map((message) => ({ rule: 'draft-shape', severity: 'revision', message })), rendered: null };

  const ctx = buildContext(run, draft, config, now);
  const mask = (msg) => ctx.terms.reduce((m, t) => (termRe(t).test(fold(m)) ? fold(m).replace(termRe(t), maskTerm(t)) : m), msg);
  const findings = Object.entries(GATES).flatMap(([rule, gate]) => [...new Set(gate(ctx, RULES[rule]))].map((message) => ({ rule, severity: RULES[rule].severity, message: mask(message) })));
  const order = ['blocker', 'revision', 'warning'];
  findings.sort((a, b) => order.indexOf(a.severity) - order.indexOf(b.severity));
  const has = (s) => findings.some((f) => f.severity === s);
  const { post, comment, altText, hash } = ctx;
  return { hash, exit: has('blocker') ? EXIT.blocked : has('revision') ? EXIT.revise : EXIT.ok, findings, rendered: { post, comment, altText } };
}
