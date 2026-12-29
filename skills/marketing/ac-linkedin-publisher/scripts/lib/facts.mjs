// Fatos do autor (factsFiles) e conferencia literal de citacoes.
import { basename } from 'node:path';
import { parseHtml, textOf } from './html.mjs';
import { parseNumbers } from './numbers.mjs';
import { readJson, readText, userPath } from './state.mjs';
import { clean, contentWords, fold, norm, words } from './text.mjs';

const CONFIRMED = new Set(['confirmed', 'confirmado', 'confirmada']);
const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Valores citados no texto, lidos como PT e como EN: "+500k", "500 mil" e "500,000" se equivalem. */
const valuesIn = (t) => ['pt', 'en'].flatMap((l) => parseNumbers(t, l)).filter((n) => n.kind !== 'year' && n.kind !== 'date').map((n) => String(n.value));
const plain = (s) => (/<[a-z/]/i.test(s) ? clean(textOf(parseHtml(s.replace(/<(?:br|\/p|\/li)\b[^>]*>/gi, ' $&')))) : s);

/** metricProvenance em lista ({metric, status}) ou mapa (metrica: status) -> [{texts, ok}]. */
function readProvenance(provenance) {
  const entries = Array.isArray(provenance) ? provenance.map((v) => [null, v]) : Object.entries(provenance ?? {});
  return entries.map(([key, v]) => ({
    ok: CONFIRMED.has(fold(isObject(v) ? v.status : v)),
    texts: [key, ...(isObject(v) ? [v.metric, v.value, v.text, v.claim] : [])].filter(Boolean).map(String),
  }));
}

/**
 * Textos utilizaveis de um JSON, sem tags HTML. Metrica nao confirmada derruba o texto que a cita; se nenhum
 * a cita, cai o objeto inteiro. Com `metrics: true`, numero sem confirmacao explicita tambem derruba o texto.
 */
export function usableStrings(value) {
  if (typeof value === 'string') return [plain(value)];
  if (typeof value === 'number') return [String(value)];
  if (Array.isArray(value)) return value.flatMap(usableStrings);
  if (!isObject(value)) return [];
  const { metricProvenance, metrics, ...rest } = value;
  let texts = Object.values(metrics === true ? rest : { metrics, ...rest }).flatMap(usableStrings);
  const provenance = readProvenance(metricProvenance);
  for (const { texts: metric } of provenance.filter((p) => !p.ok)) {
    const values = new Set(metric.flatMap(valuesIn));
    const cites = (t) => valuesIn(t).some((v) => values.has(v)) || metric.some((m) => fold(t).includes(fold(m)));
    texts = texts.some(cites) ? texts.filter((t) => !cites(t)) : [];
  }
  if (metrics !== true) return texts;
  const confirmed = new Set(provenance.filter((p) => p.ok).flatMap((p) => p.texts.flatMap(valuesIn)));
  return texts.filter((t) => ['pt', 'en'].some((l) => parseNumbers(t, l).every((n) => n.kind === 'year' || n.kind === 'date' || confirmed.has(String(n.value)))));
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

/** A frase do autor precisa ser sobre o que a citacao diz: metade das palavras dela tem de estar na prova. */
export function supports(text, quote) {
  const [claim, proof] = [contentWords(text), contentWords(quote)];
  return claim.size > 0 && [...claim].filter((w) => proof.has(w)).length / claim.size >= 0.5;
}
