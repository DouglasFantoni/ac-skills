// Funcoes de texto compartilhadas pelos gates.
import { createHash } from 'node:crypto';

export const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex');

/** Aspas, tracos e espacos em forma unica: ’ e ' sao iguais para todos os gates. */
export const norm = (s) =>
  String(s ?? '')
    .normalize('NFC')
    .replace(/[\u2018\u2019\u201B\u02BC\u00B4`]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F\u00AB\u00BB]/g, '"')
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

/** Trechos entre aspas duplas (retas ou curvas). */
export const quotedSpans = (s) => [...norm(s).matchAll(/"([^"]+)"/g)].map((m) => m[1].trim());

const contentWords = (s) => new Set(words(s).filter((w) => w.length > 3));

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

/** Casa um termo sem acento/caixa, com fronteira de palavra; espaco, hifen e ponto se equivalem. */
export const termRe = (term) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${(fold(term).match(/[\p{L}\p{N}]+|[^\p{L}\p{N}\s\-_.]+/gu) ?? []).map(escapeRe).join('[\\s\\-_.]*')}(?![\\p{L}\\p{N}])`, 'gu');

export const maskTerm = (term) => `${[...term][0]}***`;

export const clip = (s, n = 90) => (s.length > n ? `${s.slice(0, n - 1)}\u2026` : s);
