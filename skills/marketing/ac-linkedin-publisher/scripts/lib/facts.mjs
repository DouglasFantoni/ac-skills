// Fatos do autor (factsFiles) e conferencia literal de citacoes.
import { basename } from 'node:path';
import { readJson, readText, userPath } from './state.mjs';
import { fold, norm, words } from './text.mjs';

const CONFIRMED = new Set(['confirmed', 'confirmado', 'confirmada']);
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const numbersIn = (s) => s.match(/\d+(?:[.,]\d+)*/g) ?? [];

/** Textos das metricas de um metricProvenance (lista ou mapa) cujo status nao e confirmado. */
function unconfirmed(provenance) {
  const entries = Array.isArray(provenance) ? provenance.map((v) => [null, v]) : Object.entries(provenance ?? {});
  return entries
    .filter(([, v]) => !CONFIRMED.has(fold(isObject(v) ? v.status : v)))
    .map(([key, v]) => [key, ...(isObject(v) ? Object.entries(v).filter(([k]) => ['metric', 'value', 'text', 'claim'].includes(k)).map(([, x]) => String(x)) : [])].filter(Boolean));
}

/** Textos utilizaveis de um JSON. Metrica nao confirmada derruba o texto que a cita; sem correspondencia, o objeto inteiro. */
export function usableStrings(value) {
  if (typeof value === 'string') return [value];
  if (typeof value === 'number') return [String(value)];
  if (Array.isArray(value)) return value.flatMap(usableStrings);
  if (!isObject(value)) return [];
  const { metricProvenance, ...rest } = value;
  let texts = Object.values(rest).flatMap(usableStrings);
  for (const metric of unconfirmed(metricProvenance)) {
    const numbers = new Set(metric.flatMap(numbersIn));
    const cites = (t) => numbersIn(t).some((n) => numbers.has(n)) || metric.some((m) => fold(t).includes(fold(m)));
    texts = texts.some(cites) ? texts.filter((t) => !cites(t)) : [];
  }
  return texts;
}

/** [{name, text}] dos factsFiles; `name` e o que o draft cita em evidence.factsFile. */
export const loadFacts = (config) =>
  config.factsFiles.map((f) => {
    const path = userPath(f);
    return { name: basename(path), path: f, text: /\.json$/i.test(path) ? usableStrings(readJson(path)).join('\n') : readText(path) };
  });

/** Citacao literal de 3+ palavras (normalizando espaco, aspas e tracos) dentro do bloco ou do arquivo indicado. */
export function evidenceHolds(evidence, source, facts) {
  const quote = norm(evidence?.quote);
  if (words(quote).length < 3) return false;
  const where = evidence.block ? source.blocks.find((b) => b.id === evidence.block) : facts.find((f) => f.name === evidence.factsFile || f.path === evidence.factsFile);
  return Boolean(where) && norm(where.text).includes(quote);
}
