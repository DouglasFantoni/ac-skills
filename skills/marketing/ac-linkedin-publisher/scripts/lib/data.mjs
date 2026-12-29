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

/**
 * Marcas de primeira pessoa que nao sao opiniao, condicional nem referencia ao proprio artigo.
 * `proven` sao frases do autor ja provadas: saem do texto antes da busca.
 */
export function firstPerson(sentence, lang, proven = []) {
  const l = detectLang(sentence, lang);
  // "US", "I/O" e "i.e." nao sao pronome; emoji e bullet antes da frase nao atrapalham o ^
  const plain = (s) => fold(s.replace(/\bUS\b|\bU\.S\.|\bI\/O\b|\bi\.e\./g, ' ')).replace(/^[^\p{L}\p{N}]+/u, '');
  let text = plain(sentence);
  for (const p of proven.map(plain)) text = p.includes(text) ? '' : text.replace(p, ' ~ ');
  // citacao de 3+ palavras e conferida contra o artigo por outro gate
  text = text.replace(/"[^"]*"/g, (q) => (words(q).length >= 3 ? ' ~ ' : q));
  for (const re of LEXICON[l].allowedFirstPerson) text = text.replace(re, ' ~ ');
  return LEXICON[l].firstPerson.flatMap((re) => text.match(re) ?? []);
}
