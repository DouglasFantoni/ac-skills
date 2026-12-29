// Funcoes de texto compartilhadas pelos gates.
import { createHash } from 'node:crypto';

export const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex');

export const clean = (s) => s.replace(/\s+/g, ' ').trim();

/** Forma unica: NFKC desfaz letra e digito estilizados; aspas, tracos e espacos viram um so. */
export const norm = (s) =>
  String(s ?? '')
    .normalize('NFKC')
    .replace(/[\u2018\u2019\u201B\u02BC\u00B4]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u00AB\u00BB\u2039\u203A\u300C-\u300F]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

/** norm + minusculas + sem acento: base dos lexicos e das comparacoes por palavra. */
export const fold = (s) => norm(s).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

export const words = (s) => fold(s).match(/[\p{L}\p{N}]+/gu) ?? [];

export const paragraphs = (s) => s.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);

/** Frases, quebrando em linha nova e em pontuacao seguida de espaco e inicio de frase. */
export const sentences = (s) =>
  s.split(/\n+|(?<=[.!?\u2026]["'\u201D\u2019)]?)\s+(?=["'\u201C\u2018(]?[\p{Lu}\p{N}])/u).map((x) => x.trim()).filter(Boolean);

/** Nomes proprios no meio da frase ("o relatorio da Acme diz"): maiuscula depois de minuscula ou digito. */
export const properNames = (s) => s.match(/(?<=[\p{Ll}\d,;:)'"] )\p{Lu}[\p{L}\p{N}]+/gu) ?? [];

/** Trechos entre aspas duplas ou simples; apostrofo dentro de palavra nao conta. */
export const quotedSpans = (s) => [...norm(s).matchAll(/"([^"]+)"|(?<![\p{L}\p{N}])'((?:[^']|(?<=\p{L})'(?=\p{L}))+)'(?![\p{L}\p{N}])/gu)].map((m) => (m[1] ?? m[2]).trim());

/** Cerca maior que qualquer sequencia de til do conteudo: o dado nao consegue fechar o bloco. */
export const fenced = (text, lang = 'text') => {
  const fence = '~'.repeat(Math.max(4, ...(text.match(/~+/g) ?? []).map((t) => t.length + 1)));
  return `${fence}${lang}\n${text}\n${fence}`;
};

export const contentWords = (s) => new Set(words(s).filter((w) => w.length > 3));

/** Sobreposicao de palavras de conteudo, 0 a 1, relativa ao menor texto. */
export function overlap(a, b) {
  const [x, y] = [contentWords(a), contentWords(b)];
  const min = Math.min(x.size, y.size);
  return min ? [...x].filter((w) => y.has(w)).length / min : 0;
}

export function shingles(list, n) {
  const out = new Set();
  for (let i = 0; i + n <= list.length; i++) out.add(list.slice(i, i + n).join(' '));
  return out;
}

export const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Casa um termo sem acento/caixa, com fronteira de palavra. Espaco, hifen e ponto se equivalem, e A.c.m.e vale Acme. */
export const termRe = (term) => {
  const parts = fold(term).match(/[\p{L}\p{N}]+|[^\p{L}\p{N}\s\-_./]+/gu) ?? [];
  const body = parts.map((p) => [...p].map(escapeRe).join('[\\-_.]*')).join('[\\s\\-_./]*');
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'gu');
};

const LEET = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't' };
/** O texto como veio e sem os disfarces comuns: A c m e, Acme(TM), Acm3. */
export function disguises(text) {
  const plain = fold(text.replace(/[\u2122\u00AE\u00A9\u2120]/g, ''));
  const joined = plain.replace(/(?<=(?<!\p{L})\p{L}) (?=\p{L}(?!\p{L}))/gu, '');
  const unleet = plain.replace(/[\p{L}\p{N}]+/gu, (w) => (/\p{L}/u.test(w) ? w.replace(/[013457]/g, (d) => LEET[d]) : w));
  return [fold(text), plain, joined, unleet];
}

export const maskTerm = (term) => `${[...term][0]}***`;

export const clip = (s, n = 90) => (s.length > n ? `${s.slice(0, n - 1)}\u2026` : s);
