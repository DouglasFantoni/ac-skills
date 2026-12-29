// Extrai numeros, percentuais, moedas, datas e anos de texto PT ou EN, em forma comparavel.
import { fold } from './text.mjs';

const MONTHS = {
  pt: 'janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro',
  en: 'january|february|march|april|may|june|july|august|september|october|november|december',
};
const SHORT = { pt: 'jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez', en: 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec' };
const list = (text, start = 0, step = 1) => Object.fromEntries(text.split(' ').map((w, i) => [w, start + i * step]));
const WORDS = {
  pt: {
    ...list('zero um dois tres quatro cinco seis sete oito nove dez onze doze treze quatorze quinze dezesseis dezessete dezoito dezenove'),
    ...list('vinte trinta quarenta cinquenta sessenta setenta oitenta noventa cem', 20, 10),
    ...list('cento duzentos trezentos quatrocentos quinhentos seiscentos setecentos oitocentos novecentos', 100, 100),
    ...list('uma duas', 1), catorze: 14, duzentas: 200, trezentas: 300, quinhentas: 500, mil: 1000, milhao: 1e6, milhoes: 1e6, bilhao: 1e9, bilhoes: 1e9,
  },
  en: {
    ...list('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'),
    ...list('twenty thirty forty fifty sixty seventy eighty ninety', 20, 10),
    hundred: 100, thousand: 1000, million: 1e6, billion: 1e9,
  },
};
// "mil linhas" e "a hundred teams" costumam ser forca de expressao: aviso, nao bloqueio
const ROUND = new Set(['cem', 'mil', 'hundred', 'thousand']);
const JOIN = { pt: '(?: e | )', en: '(?:-| and | )' };
const wordRe = (lang, times) => {
  const any = Object.keys(WORDS[lang]).join('|');
  return new RegExp(`(?<![\\p{L}\\p{N}-])(?:${any})(?:${JOIN[lang]}(?:${any}))*(?![\\p{L}\\p{N}])(?<tail>\\s?%| percent\\b| por cento\\b| ${times}\\b)?(?<next>[ -]\\p{L}+)?`, 'gu');
};
const WORD_RE = { pt: wordRe('pt', 'vezes'), en: wordRe('en', 'times') };

/** "two hundred and five" -> 205; "setenta e tres" -> 73; "two and three" nao compoe -> null. */
function wordsValue(tokens, table) {
  let total = 0;
  let group = 0;
  for (const t of tokens) {
    const v = table[t];
    if (v === undefined) continue;
    const place = group % 100 === 0 ? 100 : group % 10 === 0 ? 10 : 1;
    if (v >= 1000) { total += (group || 1) * v; group = 0; }
    else if (t === 'hundred') group = (group || 1) * 100;
    else if (group && v >= place) return null;
    else group += v;
  }
  return total + group;
}
// expressoes prontas que nao sao dado
// Software e norma levam numero no nome (Node 22, ISO 27001). Lista curta de proposito: "Brasil 40" nao e versao.
const NAMED = /\b(?:ISO|IEC|IEEE|RFC|PEP|ES|ECMA|NIST|SOC|CWE|HTTP|TLS|Node(?:\.js)?|Python|Java|JDK|Go|Rust|PHP|Ruby|Rails|Swift|Kotlin|TypeScript|React|Angular|Vue|Next(?:\.js)?|Svelte|Django|Laravel|Spring(?: Boot)?|Postgres(?:QL)?|MySQL|MongoDB|Redis|Ubuntu|Debian|Windows|Android|iOS|macOS|Chrome|Tailwind|Vite|Webpack|ESLint|Terraform|Kubernetes|GPT|Claude|Gemini|Llama)(?: v)? \d+(?:\.\d+)*\b(?!\s?(?:%|x\b|percent|por cento|times\b|vezes\b)|[.,]\d)/g;
const IDIOMS = /\b24\/7\b|\b50\/50\b|\b10x (?:engineer|developer|dev|engenheir[oa])s?\b|\b(?:dev|engenheir[oa])s? 10x\b/gi;

// depois de numero por extenso, estas palavras indicam que nao ha substantivo contado
const NOT_NOUN = new Set('de do da dos das e ou que a o as os em no na of the and or to in on at is are was were a an'.split(' '));
const SCALE = { k: 1e3, mil: 1e3, thousand: 1e3, m: 1e6, mi: 1e6, million: 1e6, milhao: 1e6, milhoes: 1e6, b: 1e9, bi: 1e9, billion: 1e9, bilhao: 1e9, bilhoes: 1e9 };
const CURRENCY = { 'r$': 'BRL', brl: 'BRL', reais: 'BRL', 'us$': 'USD', $: 'USD', usd: 'USD', dolares: 'USD', dollars: 'USD', '€': 'EUR', eur: 'EUR', euros: 'EUR', '£': 'GBP', gbp: 'GBP' };

// "times" so e multiplicador em ingles: em portugues sao equipes
const numberRe = (times) =>
  new RegExp(
    '(?<cur>r\\$|us\\$|\\$|€|£|\\b(?:usd|brl|eur|gbp)\\b)?\\s?' +
      '(?<![\\p{L}\\p{N}_]|\\p{L}-|\\d[.,])(?<num>\\d+(?:[.,]\\d+)*)' +
      `(?<tail>\\s?(?:%|percent\\b|pct\\b|por cento\\b)|\\s?(?:pp\\b|pontos percentuais|percentage points)|x\\b|×|\\s${times}\\b)?`,
    'gu',
  );
const NUMBER_RE = { pt: numberRe('vezes'), en: numberRe('times') };
// letra colada que ainda e medida; qualquer outra (2FA, 3D, 100DaysOfCode) faz do token um nome
const ORDINAL = /^(?:st|nd|rd|th|[oa])(?![\p{L}\p{N}])/u;
const MEASURE = /^(?:k|m|mi|b|bi|ms|s|min|h|d|[kmgt]b|[kmg]?hz|px|km|cm|mm|kg|g)(?![\p{L}\p{N}])/u;

const pad = (n) => String(n).padStart(2, '0');
const blank = (s) => ' '.repeat(s.length);

/** Minusculas sem acento mantendo o tamanho, para os indices valerem no texto original. */
const foldSameLength = (s) => Array.from({ length: s.length }, (_, i) => { const f = fold(s[i]); return f.length === 1 ? f : s[i] === '\n' ? '\n' : ' '; }).join('');

function parseValue(raw, lang) {
  const [thousand, decimal] = lang === 'pt' ? ['.', ','] : [',', '.'];
  const seps = raw.match(/[.,]/g) ?? [];
  if (!seps.length) return Number(raw);
  const grouped = (s, sep) => new RegExp(`^[1-9]\\d{0,2}(\\${sep}\\d{3})+$`).test(s);
  if (grouped(raw, thousand)) return Number(raw.replaceAll(thousand, ''));
  if (seps.length === 1) return Number(raw.replace(',', '.'));
  for (const [t, d] of [[thousand, decimal], [decimal, thousand]]) {
    const cut = raw.lastIndexOf(d);
    if (cut > 0 && grouped(raw.slice(0, cut), t) && /^\d+$/.test(raw.slice(cut + 1))) return Number(`${raw.slice(0, cut).replaceAll(t, '')}.${raw.slice(cut + 1)}`);
    if (grouped(raw, t)) return Number(raw.replaceAll(t, ''));
  }
  return null; // versao (1.2.3)
}

function extractDates(text, lang, push) {
  const take = (re, build) => {
    text = text.replace(re, (...args) => {
      const m = args.slice(0, -2);
      const iso = build(m);
      if (!iso) return m[0];
      push({ kind: 'date', value: iso, index: args.at(-2), length: m[0].length });
      return blank(m[0]);
    });
  };
  const month = (name) => {
    for (const l of ['pt', 'en']) {
      for (const list of [MONTHS[l], SHORT[l]]) {
        const i = list.split('|').indexOf(name);
        if (i >= 0) return pad(i + 1);
      }
    }
    return null;
  };
  const names = `${MONTHS.pt}|${MONTHS.en}|${SHORT.pt}|${SHORT.en}`;
  take(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m) => `${m[1]}-${m[2]}-${m[3]}`);
  take(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, (m) => (lang === 'pt' ? `${m[3]}-${pad(m[2])}-${pad(m[1])}` : `${m[3]}-${pad(m[1])}-${pad(m[2])}`));
  take(new RegExp(`\\b(\\d{1,2})(?:o|st|nd|rd|th)?\\s(?:de |of )?(${names})\\b\\.?(?:(?:,| de| of)?\\s(\\d{4})\\b)?`, 'g'), (m) => `${m[3] ?? '-'}-${month(m[2])}-${pad(m[1])}`);
  take(new RegExp(`\\b(${names})\\b\\.?\\s(\\d{1,2})(?:st|nd|rd|th)?\\b(?![.,]?\\d|\\s?%)(?:,?\\s(\\d{4})\\b)?`, 'g'), (m) => `${m[3] ?? '-'}-${month(m[1])}-${pad(m[2])}`);
  take(new RegExp(`\\b(${names})\\b\\.?(?:,| de| of)?\\s(\\d{4})\\b`, 'g'), (m) => `${m[2]}-${month(m[1])}`);
  return text;
}

/**
 * [{kind, value, raw, index, currency?, word?}] em ordem. kind: count, year, percent, points, currency, times, date, version, other.
 * `word` marca quantidade pequena por extenso ou ordinal, que so gera aviso. Numero colado a letra (S3, OAuth2, GPT-5) e nome, nao dado; marcador de lista tambem fica de fora.
 */
export function parseNumbers(input, lang) {
  const original = input.replace(/\d\uFE0F?\u20E3/g, blank).replace(IDIOMS, blank).replace(NAMED, blank).normalize('NFKC'); // emoji 1️⃣ fora; ７３ vira 73
  const out = [];
  const push = (n) => out.push({ ...n, raw: original.slice(n.index, n.index + n.length).trim().replace(/[.,]$/, '') });
  let text = foldSameLength(original).replace(/https?:\/\/\S+/g, blank);
  text = extractDates(text, lang, push);
  text = text.replace(/^\s*\d{1,2}[.)](?=\s)/gm, blank);

  const re = NUMBER_RE[lang] ?? NUMBER_RE.en;
  for (const m of text.matchAll(re)) {
    const lead = m[0].length - m[0].trimStart().length;
    const index = m.index + lead;
    let length = m[0].length - lead;
    let rest = text.slice(m.index + m[0].length);
    let value = parseValue(m.groups.num, lang);
    if (value === null) { push({ kind: 'version', value: m.groups.num, index, length }); continue; }
    const tail = m.groups.tail?.trim();
    const ordinal = !tail && ORDINAL.test(rest);
    if (!tail && !ordinal && /^\p{L}/u.test(rest) && !MEASURE.test(rest)) continue;
    let kind = 'count';
    let currency;
    if (tail) kind = /^(%|percent|pct|por)/.test(tail) ? 'percent' : /^(pp|pont|perc)/.test(tail) ? 'points' : 'times';
    else {
      // "40-60%": o primeiro numero herda o percentual do segundo
      if (/^\s?(?:-|–|—|a|to)\s?\d+(?:[.,]\d+)?\s?%/.test(original.slice(m.index + m[0].length).toLowerCase())) kind = 'percent';
      const scale = rest.match(/^(?:(k|mi|bi|m|b)\b(?!\p{L})|\s(mil|mi|bi|thousand|million|billion|milhao|milhoes|bilhao|bilhoes)\b)/u);
      const letter = original[m.index + m[0].length];
      if (scale && !(/^[mb]$/.test(scale[1] ?? '') && letter === letter?.toLowerCase())) {
        value = Number((value * SCALE[scale[1] ?? scale[2]]).toPrecision(12));
        length += scale[0].length;
        rest = rest.slice(scale[0].length);
        kind = 'scaled';
      }
      const after = rest.match(/^\s(?:de )?(reais|dolares|dollars|euros|usd|brl|eur|gbp)\b/);
      if (m.groups.cur || after) {
        kind = 'currency';
        currency = CURRENCY[m.groups.cur ?? after[1]];
        if (after) length += after[0].length;
      } else if (kind === 'scaled') kind = 'count';
      else if (kind === 'count' && /^(19|20)\d{2}$/.test(m.groups.num)) kind = 'year';
    }
    push({ kind, value, index, length, ...(currency && { currency }), ...(ordinal && value <= 10 && { word: true }) });
  }

  // "5 mil" ja foi lido: o "mil" nao conta de novo
  for (const n of out) text = text.slice(0, n.index) + blank(text.slice(n.index, n.index + n.length)) + text.slice(n.index + n.length);

  // digito de outra escrita: nao interpreta, mas tambem nao deixa passar
  for (const m of text.matchAll(/(?![0-9])\p{Nd}+/gu)) push({ kind: 'other', value: m[0], index: m.index, length: m[0].length });

  for (const m of text.matchAll(WORD_RE[lang])) {
    const { tail, next } = m.groups;
    const phrase = m[0].slice(0, m[0].length - (next?.length ?? 0));
    const tokens = phrase.slice(0, phrase.length - (tail?.length ?? 0)).split(/[ -]/);
    const value = wordsValue(tokens, WORDS[lang]);
    if (value === null) {
      let at = m.index;
      for (const t of tokens) {
        const v = WORDS[lang][t];
        if (v !== undefined && v !== 1) push({ kind: 'count', value: v, index: at, length: t.length, ...(v <= 10 && { word: true }) });
        at += t.length + 1;
      }
      continue;
    }
    const kind = !tail ? 'count' : /vezes|times/.test(tail) ? 'times' : 'percent';
    // "um", "uma" e "one" sozinhos sao artigo; ate dez, so conta seguido de substantivo
    if (kind === 'count' && (value === 1 || (value <= 10 && (!next || NOT_NOUN.has(next.slice(1)))))) continue;
    push({ kind, value, index: m.index, length: phrase.length, ...((value <= 10 || ROUND.has(phrase)) && kind !== 'percent' && { word: true }) });
  }
  return out.sort((a, b) => a.index - b.index);
}

const loose = (k) => (k === 'year' ? 'count' : k);

/** O numero `n` do post esta sustentado pelo fato `f`? Mesmo valor E mesmo tipo de unidade. */
export function sameNumber(n, f) {
  if (n.kind === 'date' && f.kind === 'date') {
    // o post pode ser menos preciso que o artigo (mes e ano, ou dia e mes)
    const [ny, nm, nd] = splitDate(n.value);
    const [fy, fm, fd] = splitDate(f.value);
    return [[ny, fy], [nm, fm], [nd, fd]].every(([a, b]) => !a || a === b);
  }
  if (n.kind === 'year' && f.kind === 'date') return splitDate(f.value)[0] === String(n.value);
  if (loose(n.kind) !== loose(f.kind)) return false;
  return n.value === f.value && n.currency === f.currency;
}
const splitDate = (iso) => (iso.startsWith('--') ? [null, ...iso.slice(2).split('-')] : iso.split('-'));
