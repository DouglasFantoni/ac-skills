// Dados versionados da skill: regras, lexicos e hooks.
import { readFileSync } from 'node:fs';
import { fold } from './text.mjs';

const load = (name) => JSON.parse(readFileSync(new URL(`../../data/${name}.json`, import.meta.url), 'utf8'));

export const { rules: RULES, review: REVIEW } = load('rules');
export const HOOKS = load('hooks');

const compile = ({ _doc, stopwords, ...lists }) => ({
  stopwords: new Set(stopwords),
  ...Object.fromEntries(Object.entries(lists).map(([k, list]) => [k, list.map((re) => new RegExp(re, 'gu'))])),
});
export const LEXICON = { pt: compile(load('lexicon-pt')), en: compile(load('lexicon-en')) };

/** Trechos do texto (ja dobrado) que casam com a lista nos lexicos dados. */
export function lexiconHits(list, text, langs = ['pt', 'en']) {
  const t = fold(text);
  return langs.flatMap((l) => LEXICON[l][list].flatMap((re) => [...t.matchAll(re)].map((m) => m[0])));
}
