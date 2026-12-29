// Dados versionados da skill: regras, lexicos e hooks.
import { readFileSync } from 'node:fs';
import { fold, words } from './text.mjs';

const load = (name) => JSON.parse(readFileSync(new URL(`../../data/${name}.json`, import.meta.url), 'utf8'));

export const { rules: RULES, review: REVIEW } = load('rules');
export const HOOKS = load('hooks');

const compile = ({ _doc, stopwords, ...lists }) => ({
  stopwords: new Set(stopwords),
  ...Object.fromEntries(Object.entries(lists).map(([k, list]) => [k, list.map((re) => new RegExp(re, 'gu'))])),
});
export const LEXICON = { pt: compile(load('lexicon-pt')), en: compile(load('lexicon-en')) };

/** Trechos que casam com a lista nos lexicos dados. */
export function lexiconHits(list, text, langs = ['pt', 'en']) {
  const t = fold(text).replace(/^[^\p{L}\p{N}"']+/u, '');
  return langs.flatMap((l) => LEXICON[l][list].flatMap((re) => [...t.matchAll(re)].map((m) => m[0])));
}

const stopwordCount = (text, lang) => words(text).filter((w) => LEXICON[lang].stopwords.has(w)).length;
/** Idioma pelas palavras comuns; `fallback` decide o empate. */
export function detectLang(text, fallback) {
  const other = fallback === 'pt' ? 'en' : 'pt';
  return stopwordCount(text, other) > stopwordCount(text, fallback) ? other : fallback;
}

// US, us-east-1, I/O, i.e., "Type I", "for i in", capitulo VI e o editor Vim: parecem pronome ou verbo e nao sao
const NOT_PERSON = /\bUS\b|\bU\.S\.|\bus-[a-z]+(?:-\d)?\b|\bI\/O\b|\bi\.e\.|\b(?:Type|Phase|Part|Chapter|Class|Tier|Level|Act) [IVX]+\b|\b[Ff]or i\b|\bi(?=\s*[=<+\]])|\b[VXL]+I{1,3}\b|\bVIM\b|(?<=\S )Vim\b|^Vim(?= (?!d[eao]s?\b|para\b|pra\b))/g;

/**
 * Marcas de primeira pessoa que nao sao opiniao, condicional nem referencia ao proprio artigo.
 * `proven` sao frases do autor ja provadas: saem do texto antes da busca.
 */
export function firstPerson(sentence, lang, proven = []) {
  const l = detectLang(sentence, lang);
  // frase em outro idioma pode misturar os dois: valem as duas listas
  const langs = l === lang ? [l] : [l, lang];
  const plain = (s) => fold(s.replace(NOT_PERSON, ' ~ ')).replace(/^[^\p{L}\p{N}]+/u, '');
  let text = plain(sentence);
  for (const p of proven.map(plain)) text = p.includes(text) ? '' : text.replace(p, ' ~ ');
  // citacao de 3+ palavras e conferida contra o artigo por outro gate
  text = text.replace(/"[^"]*"/g, (q) => (words(q).length >= 3 ? ' ~ ' : q));
  for (const re of langs.flatMap((x) => LEXICON[x].allowedFirstPerson)) text = text.replace(re, ' ~ ');
  return langs.flatMap((x) => LEXICON[x].firstPerson).flatMap((re) => text.match(re) ?? []);
}
