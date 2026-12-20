#!/usr/bin/env node
// ac-personal-data-remover: audita arquivos/pastas atras de dados pessoais e segredos e troca os escolhidos
// por variaveis \{{AC_NOME}}. Os valores ficam FORA do repo (vars.json). Sem dependencias; Node >= 18.
//
// Comandos:
//   audit <caminho> [--json]         auditoria completa (PASS/WARN/FAIL por check) com acao sugerida; o agente decide
//   scan <caminho> [--extra]         procura e mostra (mascarado); grava sidecar com os valores
//   apply <caminho> [--write]        troca por {{AC_*}} (dry-run por padrao; --write grava, com backup)
//   verify <caminho> [--extra]       reprocura; exit 1 se sobrou algo; --staged varre o INDEX do git (pre-commit)
//   set <AC_NOME>                    grava uma variavel lendo o valor do stdin (nao vai para o historico do shell)
//   vars                             lista os NOMES das variaveis definidas (nunca os valores)
//   --terms <arquivo.json>           (audit/scan/verify) nomes a procurar sem virar variavel: empresas, clientes, pessoas
//
// Regra de ouro: este script nunca imprime valores reais; so mascara (ex.: "12***(len 14)").
// Exit: 0 ok/limpo/PASS-WARN; 1 achados/FAIL/erro; 2 comando desconhecido.
import { createHmac, randomBytes } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', '.skills-manager', '__pycache__']);
const BINARY_EXT = /\.(png|jpe?g|gif|ico|webp|pdf|zip|gz|xz|7z|woff2?|ttf|eot|mp[34]|wav|exe|dll|bin)$/i;
const MAX_BYTES = 2 * 1024 * 1024;
const NAME_RE = /^AC_[A-Z][A-Z0-9_]*$/;
const PLACEHOLDER_RE = /\{\{AC_[A-Z][A-Z0-9_]*\}\}/g;
const GENERIC_USERS = new Set(['user', 'users', 'you', 'name', 'username', 'usuario', 'seu-usuario', 'public', 'default', 'all users', 'defaultuser0', 'runner', 'root', 'admin', 'administrator', 'ubuntu', 'node', 'vscode', 'codespace', 'linuxbrew', 'shared', 'guest', 'nome']);
const PLACEHOLDER_VALUE = /^(?:x{3,}|\*+|your[_-]|<|\{\{|\$|%|process\.env|os\.environ|example|changeme|placeholder|true$|false$|null$|undefined$)/i;
const WORD = /[\p{L}\p{N}_]/u;

const isVar = (v) => /^\{\{AC_[A-Z0-9_]+\}\}$/.test(v);
const generic = (v) => isVar(v) || v.length < 2 || /^[$%<{]/.test(v) || !/[\p{L}\p{N}]/u.test(v) || GENERIC_USERS.has(v.toLowerCase());

/** Digitos verificadores de CPF/CNPJ: documento com DV invalido (ou digitos todos iguais) e ficticio. */
const digitsOf = (v) => v.replace(/\D/g, '');
export function validCpf(v) {
  const d = digitsOf(v);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const dv = (n) => {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += Number(d[i]) * (n + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
}
export function validCnpj(v) {
  const d = digitsOf(v);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const dv = (n) => {
    const w = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let sum = 0;
    for (let i = 0; i < n; i++) sum += Number(d[i]) * w[i];
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12) === Number(d[12]) && dv(13) === Number(d[13]);
}
/** Dominios reservados para exemplo (RFC 2606/6761) e o equivalente em PT: nunca sao e-mail real. */
const RESERVED_EMAIL = /@(?:[A-Za-z0-9-]+\.)*(?:example\.(?:com|org|net)|exemplo\.com(?:\.br)?)$|\.(?:example|test|invalid|localhost)$/i;
/** E-mails publicos de bots (montados em runtime para o scan do repo nao bloquear o proprio script). */
const BOT_EMAILS = new Set([['support', 'github.com'].join('@')]);
/** Telefone de exemplo: os 8 ultimos digitos todos iguais (ex.: 90000-0000, 99999-9999). */
const placeholderPhone = (v) => /^(\d)\1{7}$/.test(digitsOf(v).slice(-8));

/** Detectores. `group`: indice do grupo de captura que e o valor (senao, o match inteiro). */
export const DETECTORS = [
  { kind: 'private-key', secret: true, base: 'AC_SECRET_PRIVATE_KEY', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g },
  { kind: 'github-token', secret: true, base: 'AC_SECRET_GITHUB_TOKEN', re: /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/g },
  { kind: 'api-key', secret: true, base: 'AC_SECRET_API_KEY', re: /\bsk-[A-Za-z0-9_-]{20,}\b/g },
  { kind: 'aws-key', secret: true, base: 'AC_SECRET_AWS_KEY', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { kind: 'slack-token', secret: true, base: 'AC_SECRET_SLACK_TOKEN', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { kind: 'jwt', secret: true, base: 'AC_SECRET_JWT', re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
  { kind: 'bearer', secret: true, base: 'AC_SECRET_BEARER', group: 1, re: /Bearer\s+([A-Za-z0-9._~+/-]{20,}=*)/g },
  {
    // aceita DB_PASSWORD=..., "password": "...", senha: ...
    kind: 'credential', secret: true, base: 'AC_SECRET_CREDENTIAL', group: 1,
    re: /(?:\b|(?<=_))(?:password|passwd|senha|secret|token|api[_-]?key)["']?\s*[:=]\s*["']?([A-Za-z0-9/+_.@!#%^&*~-]{8,})["']?/gi,
    ignore: (v) => PLACEHOLDER_VALUE.test(v) || !(/\d/.test(v) || v.length >= 20),
  },
  { kind: 'cpf', base: 'AC_CPF', re: /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, ignore: (v) => !validCpf(v) },
  { kind: 'cnpj', base: 'AC_CNPJ', re: /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, ignore: (v) => !validCnpj(v) },
  {
    // lookbehind: so comeca no inicio da "palavra" (evita custo quadratico em linhas longas sem @)
    kind: 'email', base: 'AC_EMAIL', re: /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g,
    // BOT_EMAILS: assinatura publica do dependabot ("Signed-off-by"), aparece nas mensagens de commit
    ignore: (v) => RESERVED_EMAIL.test(v) || BOT_EMAILS.has(v.toLowerCase()) || /^(?:noreply|no-reply|git)@|@users\.noreply\.github\.com$|@\d+x\.|\.(?:png|jpe?g|gif|svg|webp|js|ts|css|json|md)$/i.test(v),
  },
  { kind: 'phone-br', base: 'AC_PHONE', re: /(?:\+55\s?)?\(?\b\d{2}\)?\s?9?\d{4}-\d{4}\b/g, ignore: placeholderPhone },
  { kind: 'os-user', base: 'AC_OS_USER', group: 1, re: /[A-Za-z]:\\Users\\([^\\\s"'`<>|:*?]+)/g, ignore: generic },
  { kind: 'os-user', base: 'AC_OS_USER', group: 1, re: /[A-Za-z]:\\\\Users\\\\([^\\\s"'`<>|:*?]+)/g, ignore: generic },
  { kind: 'os-user', base: 'AC_OS_USER', group: 1, re: /\/mnt\/[a-z]\/Users\/([^/\s"'<>]+)/g, ignore: generic },
  { kind: 'os-user', base: 'AC_OS_USER', group: 1, re: /(?<![A-Za-z0-9_-])\/home\/([a-z_][a-z0-9_-]*)\b/g, ignore: generic },
  { kind: 'os-user', base: 'AC_OS_USER', group: 1, re: /(?<![A-Za-z/])\/Users\/([A-Za-z0-9._-]+)/g, ignore: generic },
];

/** Detectores extras, usados pelo "audit" (e por scan/verify com --extra). Mais ruido; sempre exigem decisao. */
export const EXTRA_DETECTORS = [
  { kind: 'url-secret', secret: true, base: 'AC_SECRET_URL_PARAM', group: 1, re: /[?&](?:token|access_token|api_?key|key|sig|signature|secret)=([A-Za-z0-9%_.~-]{12,})/gi, ignore: (v) => PLACEHOLDER_VALUE.test(v) },
  { kind: 'google-id', base: 'AC_GOOGLE_FILE_ID', group: 1, re: /(?:docs|drive)\.google\.com\/(?:(?:document|spreadsheets|presentation|forms)\/d|file\/d|drive\/folders)\/([A-Za-z0-9_-]{20,})/g },
  { kind: 'notion-id', base: 'AC_NOTION_ID', group: 1, re: /notion\.so\/[A-Za-z0-9%-]*?([0-9a-f]{32})\b/g },
  { kind: 'aws-account', base: 'AC_AWS_ACCOUNT_ID', group: 1, re: /arn:aws[a-z-]*:[a-z0-9-]*:[a-z0-9-]*:(\d{12})\b/g },
  { kind: 'internal-host', base: 'AC_INTERNAL_HOST', re: /(?<![a-z0-9.-])[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:internal|corp|lan|intra|local)\b|(?<![a-z0-9.-])[a-z0-9-]+\.ngrok(?:-free)?\.(?:app|io|dev)\b/gi, ignore: (v) => /^(?:localhost|host)\.local$/i.test(v) || /(?:^|\.)(?:chrome|browser|storage|window|document|self|this|process|config|settings)\./i.test(v) },
  { kind: 'ip-address', base: 'AC_IP_ADDRESS', re: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g, ignore: (v) => /^(?:127\.|0\.|255\.|8\.8\.|1\.1\.1\.1$)/.test(v) },
];

export const stateDir = () => process.env.AC_SKILLS_STATE ?? join(homedir(), '.skills-manager');
export const varsFile = () => join(stateDir(), 'vars.json');

/** Le JSON sem deixar o erro do parser vazar trecho do conteudo (Node >= 20 cita o texto no erro). */
function readJson(file, label) {
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    if (e && e.code) throw new Error(`nao consegui ler ${label}: ${file} (${e.code})`);
    throw new Error(`${label} invalido (JSON malformado): ${file}`);
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error(`${label} invalido: ${file}`);
  return raw;
}

export function loadVars(file = varsFile()) {
  if (!existsSync(file)) return {};
  return readJson(file, 'vars.json');
}

/** Variaveis conhecidas para PROCURAR: vars.json + ambiente AC_* (o ambiente vence). Nunca e gravado. */
export function knownVars(file = varsFile(), env = process.env) {
  const out = { ...loadVars(file) };
  for (const [k, v] of Object.entries(env)) if (v !== undefined && NAME_RE.test(k) && !k.startsWith('AC_SKILLS_')) out[k] = v;
  return out;
}

function mkdirPrivate(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try { chmodSync(dir, 0o700); } catch { /* Windows */ }
}

function writePrivate(file, text) {
  mkdirPrivate(dirname(file));
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, text, { mode: 0o600 }); // mode vale na criacao; chmod cobre arquivo ja existente
  try { chmodSync(tmp, 0o600); } catch { /* Windows */ }
  renameSync(tmp, file); // atomico: nunca deixa vars.json pela metade
}

/** Mesmas regras do acs para um valor de variavel (sem citar o valor na mensagem). */
export function valueProblem(value) {
  if (!value) return 'valor vazio';
  if (value.length > 4096) return 'valor longo demais (maximo 4096 caracteres)';
  if (/[\u0000-\u001f\u007f]/.test(value)) return 'valor com quebra de linha ou caractere de controle';
  if (value.includes('\uFFFD')) return 'valor com caractere invalido (encoding); no PowerShell 5.1 defina $OutputEncoding = [Text.UTF8Encoding]::new()';
  return null;
}

const NUMERIC_KINDS = new Set(['cpf', 'cnpj', 'phone-br', 'cep', 'aws-account']);
export function mask(value, secret, kind = '') {
  // documentos e telefones: nem os primeiros digitos (o espaco de busca ficaria pequeno demais);
  // termos do --terms: lista curta e conhecida, 2 letras + tamanho ja identificariam o nome
  if (secret || NUMERIC_KINDS.has(kind) || kind === 'known-term') return `***(len ${value.length})`;
  const head = value.slice(0, Math.min(2, Math.floor(value.length / 3)));
  return `${head}***(len ${value.length})`;
}

/** Chave local aleatoria (600): sem ela o id nao permite recuperar o valor por forca bruta (CPF tem so ~10^9 possibilidades). */
let ID_KEY = null;
function idKey() {
  if (ID_KEY) return ID_KEY;
  const f = join(stateDir(), 'scrub.key');
  try {
    ID_KEY = readFileSync(f, 'utf8').trim();
  } catch {
    ID_KEY = randomBytes(32).toString('hex');
    writePrivate(f, `${ID_KEY}\n`);
  }
  return ID_KEY;
}
const idOf = (kind, value) => createHmac('sha256', idKey()).update(`${kind}\0${value}`).digest('hex').slice(0, 8);

/**
 * Termos a procurar sem virar variavel (--terms): nomes de empresas, clientes, pessoas. Comparacao sem
 * caixa e sem acento, palavra inteira; termo com mais de uma palavra tambem e procurado como slug
 * (`foo-bar`, `foo_bar`, `foobar`), que e como aparece em ids e nomes de arquivo. Formatos aceitos:
 * ["a", "b"], {"terms": [...]} ou {"doNotName": [{"term": "a", "variants": ["b"]}]}.
 * O arquivo fica FORA do repo; nenhum termo e impresso (so mascarado).
 */
let TERMS = [];
const foldChar = (c) => {
  const f = c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  if (f.length === 1) return f;
  const l = c.toLowerCase();
  return l.length === c.length ? l : c;
};
/**
 * Sem acento e minusculo, preservando o comprimento (indices continuam valendo no original).
 * So passa por foldChar o que nao e ASCII minusculo: no historico grande, o caso comum e quase so ASCII.
 */
export const foldText = (t) => t.replace(/[A-Z]+|[^\x00-\x7f]/gu, (s) => (s.length > 1 || s.charCodeAt(0) < 0x80 ? s.toLowerCase() : foldChar(s)));
/** Fronteira de termo: letra/digito colado nao e fronteira; `_` e troca minuscula->Maiuscula (camelCase) sao. */
const TERM_CHAR = /[\p{L}\p{N}]/u;
const isLower = (c) => c !== undefined && c !== c.toUpperCase();
const isUpper = (c) => c !== undefined && c !== c.toLowerCase();
const termBoundary = (text, i) => i <= 0 || i >= text.length || !TERM_CHAR.test(text[i - 1]) || !TERM_CHAR.test(text[i]) || (isLower(text[i - 1]) && isUpper(text[i]));
export function loadTerms(file, root) {
  if (!file) return [];
  if (root) {
    let inside = false;
    try { const r = relative(realpathSync(root), realpathSync(file)); inside = !r.startsWith('..') && !isAbsolute(r); } catch { /* arquivo inexistente: o erro sai abaixo */ }
    if (inside) throw new Error('--terms: o arquivo de termos esta dentro do caminho auditado; mova-o para fora do repo (permissao 600)');
  }
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new Error(`--terms: nao consegui ler ${file}${e && e.code ? ` (${e.code})` : ' (JSON malformado)'}`);
  }
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.terms) ? raw.terms : Array.isArray(raw?.doNotName) ? raw.doNotName : null;
  if (!list) throw new Error('--terms: use ["a","b"], {"terms": [...]} ou {"doNotName": [{"term": ..., "variants": [...]}]}');
  const out = new Map(); // forma procurada -> termo principal (variantes e slugs viram um achado so)
  let short = 0;
  for (const item of list) {
    const values = typeof item === 'string' ? [item] : item && typeof item.term === 'string' ? [item.term, ...(Array.isArray(item.variants) ? item.variants : [])] : [];
    const canon = values.length ? foldText(String(values[0]).trim()) : '';
    for (const v of values) {
      if (typeof v !== 'string') continue;
      const f = foldText(v.trim());
      if (f.length < 3) { if (f) short++; continue; }
      const c = canon.length >= 3 ? canon : f;
      if (!out.has(f)) out.set(f, c);
      const words = f.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      if (words.length > 1) for (const j of [' ', '-', '_', '.', '']) if (!out.has(words.join(j))) out.set(words.join(j), c);
    }
  }
  // so contagens no stderr: nunca o termo
  if (short) console.error(`aviso: --terms: ${short} termo(s) com menos de 3 caracteres ignorado(s)`);
  if (!out.size) console.error('aviso: --terms: nenhum termo carregado');
  return [...out].sort((a, b) => b[0].length - a[0].length);
}
export const setTerms = (terms) => {
  TERMS = terms;
};

/** Acha todos os trechos sensiveis de um texto. `known` = variaveis ja definidas ({NOME: valor}). */
export function scanText(text, known = {}, extra = false) {
  const hits = [];
  let order = 0;
  for (const [name, value] of Object.entries(known)) {
    if (typeof value !== 'string' || value.length < 3) continue;
    const secret = name.startsWith('AC_SECRET_'); // so vem do ambiente; vars.json recusa segredo
    for (let i = text.indexOf(value); i !== -1; i = text.indexOf(value, i + 1)) {
      const end = i + value.length;
      // palavra inteira: "Ana" nao casa dentro de "Banana"
      if (WORD.test(value[0]) && i > 0 && WORD.test(text[i - 1])) continue;
      if (WORD.test(value[value.length - 1]) && end < text.length && WORD.test(text[end])) continue;
      hits.push({ start: i, end, kind: secret ? 'known-secret' : 'known-variable', secret, value, base: name, fixedName: name, order: order++ });
    }
  }
  if (TERMS.length) {
    const base = foldText(text); // mesmo comprimento do original (foldChar nunca muda o tamanho)
    if (base.length !== text.length) throw new Error('--terms: falha interna ao normalizar o texto (comprimento mudou)');
    for (const t of TERMS) {
      const [term, canon] = Array.isArray(t) ? t : [t, t];
      for (let i = base.indexOf(term); i !== -1; i = base.indexOf(term, i + 1)) {
        const end = i + term.length;
        if (!termBoundary(text, i) || !termBoundary(text, end)) continue;
        // value = termo principal normalizado: "ACME", "Acmé", "acme-x" e as variantes sao um achado so (um id, uma decisao)
        hits.push({ start: i, end, kind: 'known-term', secret: false, value: canon, base: 'AC_TERM', order: order++ });
      }
    }
  }
  for (const d of extra ? [...DETECTORS, ...EXTRA_DETECTORS] : DETECTORS) {
    const re = new RegExp(d.re.source, d.re.flags.includes('d') ? d.re.flags : `${d.re.flags}d`);
    for (const m of text.matchAll(re)) {
      const g = d.group ?? 0;
      const value = m[g];
      if (!value || isVar(value) || (d.ignore && d.ignore(value))) continue;
      const [start, end] = m.indices[g];
      hits.push({ start, end, kind: d.kind, secret: !!d.secret, value, base: d.base, order: order++ });
    }
  }
  // nunca mexe dentro de um placeholder ja existente (\{{AC_OS_USER}} contem "USER")
  const vars = [...text.matchAll(PLACEHOLDER_RE)].map((m) => [m.index, m.index + m[0].length]);
  hits.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start) || a.order - b.order);
  const out = [];
  let last = -1;
  let v = 0; // placeholders e hits estao ordenados por inicio: um ponteiro basta
  for (const h of hits) {
    while (v < vars.length && vars[v][1] <= h.start) v++;
    if (v < vars.length && vars[v][0] < h.end) continue;
    if (h.start < last) continue; // sobreposto: fica o primeiro/maior
    out.push(h);
    last = h.end;
  }
  return out;
}

/** Caminhos ignorados: .scrubignore na raiz (um prefixo relativo por linha, # comenta) + --exclude. Ex.: cli/src/ (fixtures de teste). */
let EXCLUDES = [];
function loadExcludes(root, cli) {
  const list = [...cli];
  try {
    const f = join(statSync(root).isDirectory() ? root : dirname(root), '.scrubignore');
    for (const line of readFileSync(f, 'utf8').split(/\r?\n/)) if (line.trim() && !line.trim().startsWith('#')) list.push(line.trim());
  } catch { /* sem .scrubignore */ }
  return list.map((x) => x.replace(/\\/g, '/').replace(/^\.\//, ''));
}

function listFiles(root, top = root) {
  const st = statSync(root);
  if (st.isFile()) return [root];
  const out = [];
  for (const ent of readdirSync(root, { withFileTypes: true })) {
    if (SKIP_DIRS.has(ent.name)) continue;
    const p = join(root, ent.name);
    const rel = `${relative(top, p).split(sep).join('/')}${ent.isDirectory() ? '/' : ''}`;
    if (EXCLUDES.some((x) => rel === x || rel.startsWith(x.endsWith('/') ? x : `${x}/`))) continue;
    if (ent.isDirectory()) out.push(...listFiles(p, top));
    else if (ent.isFile()) out.push(p);
  }
  return out.sort();
}

// ignoreBOM: true mantem o BOM no texto: regravar nao o remove (um .ps1 sem BOM vira ANSI no PowerShell 5.1)
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** { text } ou { text: null, reason }. Nao-UTF-8 (ex.: .ps1 em ANSI/UTF-16) fica de fora para nao corromper ao gravar. */
function readTextInfo(file) {
  if (BINARY_EXT.test(file)) return { text: null, reason: 'binario' };
  if (statSync(file).size > MAX_BYTES) return { text: null, reason: '> 2 MB' };
  const buf = readFileSync(file);
  if (buf.subarray(0, 8000).includes(0)) return { text: null, reason: 'binario ou UTF-16' };
  try {
    return { text: UTF8.decode(buf) };
  } catch {
    return { text: null, reason: 'encoding nao UTF-8' };
  }
}

const readText = (file) => readTextInfo(file).text;

/** Numero da linha (1-based) de um indice, com busca binaria nas quebras. */
function lineIndex(text) {
  const nl = [];
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) nl.push(i);
  return (pos) => {
    let lo = 0;
    let hi = nl.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (nl[m] < pos) lo = m + 1;
      else hi = m;
    }
    return lo + 1;
  };
}

/** Caminho relativo com os trechos sensiveis trocados por *** (nome de arquivo tambem vaza dado). */
function safeRel(rel, known) {
  const hits = scanText(rel, known);
  let out = '';
  let pos = 0;
  for (const h of hits) {
    out += `${rel.slice(pos, h.start)}***`;
    pos = h.end;
  }
  return out + rel.slice(pos);
}

const baseOf = (root) => (statSync(root).isFile() ? dirname(root) : root);
const relOf = (base, file) => relative(base, file) || basename(file);

/** Varre uma arvore e agrega por valor. Retorna { findings, files, skipped }. */
export function scanTree(root, known = {}, extra = false) {
  const map = new Map();
  const base = baseOf(root);
  let files = 0;
  const skipped = [];
  for (const file of listFiles(root)) {
    const { text, reason } = readTextInfo(file);
    const rel = safeRel(relOf(base, file), known);
    if (text === null) { skipped.push({ file: rel, reason }); continue; }
    files++;
    const lineOf = lineIndex(text);
    for (const h of scanText(text, known, extra)) {
      const key = `${h.kind}\0${h.value}`;
      let f = map.get(key);
      if (!f) {
        f = { id: idOf(h.kind, h.value), kind: h.kind, secret: h.secret, value: h.value, base: h.base, fixedName: h.fixedName ?? null, locations: [] };
        map.set(key, f);
      }
      f.locations.push({ file: rel, line: lineOf(h.start) });
    }
  }
  const findings = [...map.values()];
  // nomes sugeridos: base, base_2, base_3... por valor distinto, sem colidir com variavel ja definida
  const counters = new Map();
  for (const f of findings) {
    if (f.fixedName) { f.suggested = f.fixedName; continue; }
    let n = counters.get(f.base) ?? 0;
    let name;
    do {
      n++;
      name = n === 1 ? f.base : `${f.base}_${n}`;
    } while (known[name] !== undefined);
    counters.set(f.base, n);
    f.suggested = name;
  }
  return { findings, files, skipped };
}

/**
 * Troca os achados escolhidos (id -> NOME) por {{NOME}} em um texto.
 * Se houver barras invertidas logo antes (caminho Windows), dobra a sequencia: o render do acs le
 * barras em pares, entao `C:\Users\` + `\{{AC_OS_USER}}` volta a ser `C:\Users\<valor>`.
 */
export function replaceText(text, known, nameById, extra = false) {
  let out = '';
  let pos = 0;
  let count = 0;
  for (const h of scanText(text, known, extra)) {
    const name = nameById.get(idOf(h.kind, h.value));
    if (!name) continue;
    const before = text.slice(pos, h.start);
    const slashes = before.length - before.replace(/\\+$/, '').length;
    out += before + '\\'.repeat(slashes) + `{{${name}}}`;
    pos = h.end;
    count++;
  }
  return { text: out + text.slice(pos), count };
}

const sidecarFile = () => join(stateDir(), 'scrub-findings.json');

function saveSidecar(root, findings, extra) {
  if (!findings.length) { rmSync(sidecarFile(), { force: true }); return; } // nao deixa achado velho para o apply
  writePrivate(sidecarFile(), `${JSON.stringify({ createdAt: new Date().toISOString(), root, extra, findings }, null, 2)}\n`);
}

const where = (f) => f.locations.slice(0, 3).map((l) => `${l.file}:${l.line}`).join(', ') + (f.locations.length > 3 ? ` (+${f.locations.length - 3})` : '');

function printFindings(findings) {
  for (const f of findings) {
    console.log(`${f.id}  ${f.kind.padEnd(20)} ${f.suggested.padEnd(26)} x${f.locations.length}  ${mask(f.value, f.secret, f.kind)}  ${where(f)}`);
  }
}

function cmdScan(root, opts) {
  const known = knownVars(opts.vars);
  const { findings, files, skipped } = scanTree(root, known, opts.extra);
  saveSidecar(root, findings, opts.extra);
  console.log(`${files} arquivo(s) de texto varridos em ${root}${skipped.length ? ` (${skipped.length} nao lido(s); veja "audit")` : ''}`);
  if (!findings.length) { console.log('Nada encontrado.'); return 0; }
  console.log('id        tipo                 variavel sugerida          ocorr.  valor (mascarado)  onde');
  printFindings(findings);
  console.log(`\n${findings.length} achado(s). Valores reais ficam so em ${sidecarFile()} (permissao 600); nunca os imprima.`);
  console.log('Segredos (AC_SECRET_*) NAO viram variavel de arquivo: troque por leitura de variavel de ambiente e rotacione o segredo.');
  return 1;
}

function cmdApply(root, opts) {
  if (!existsSync(sidecarFile())) throw new Error('rode "audit" ou "scan" antes: nao ha achados salvos.');
  const side = readJson(sidecarFile(), 'scrub-findings.json');
  if (resolve(side.root) !== resolve(root)) throw new Error(`os achados salvos sao de outro caminho (${side.root}); rode "audit" de novo.`);
  const stored = loadVars(opts.vars); // o que sera gravado
  const known = knownVars(opts.vars); // o que sera procurado (inclui ambiente)
  const ids = new Set(side.findings.map((f) => f.id));
  const checkId = (id, flag) => { if (!ids.has(id)) throw new Error(`${flag}: id desconhecido "${id}" (veja a saida do audit/scan)`); };
  const rename = new Map();
  for (const spec of opts.name) {
    const [id, name] = spec.split('=');
    if (!id || !name) throw new Error(`--name invalido: "${spec}" (use id=AC_NOME)`);
    checkId(id, '--name');
    rename.set(id, name);
  }
  const only = opts.only ? new Set(opts.only.split(',').filter(Boolean)) : null;
  const pick = opts.ids ? new Set(opts.ids.split(',').filter(Boolean)) : null;
  const skip = new Set((opts.skip ?? '').split(',').filter(Boolean));
  for (const id of [...(pick ?? []), ...skip]) checkId(id, '--ids/--skip');

  const nameById = new Map();
  const newVars = {};
  for (const f of side.findings) {
    if ((only && !only.has(f.kind)) || (pick && !pick.has(f.id)) || skip.has(f.id)) continue;
    const name = rename.get(f.id) ?? f.suggested;
    if (!NAME_RE.test(name)) throw new Error(`nome de variavel invalido: ${name} (use AC_MAIUSCULAS_COM_UNDERSCORE)`);
    if (f.secret && !name.startsWith('AC_SECRET_')) throw new Error(`segredo ${f.id} precisa de nome AC_SECRET_*`);
    if (!f.secret && name.startsWith('AC_SECRET_')) throw new Error(`${f.id} nao e segredo; nao use o prefixo AC_SECRET_`);
    if (!f.secret && !f.fixedName) {
      const exists = known[name] ?? newVars[name];
      if (exists !== undefined && exists !== f.value) throw new Error(`${name} ja existe com outro valor; escolha outro nome com --name ${f.id}=...`);
      newVars[name] = f.value;
    }
    nameById.set(f.id, name);
  }
  if (!nameById.size) { console.log('Nada selecionado.'); return 0; }

  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const backupRoot = join(stateDir(), 'backups', ts);
  let total = 0;
  const perFile = [];
  const base = baseOf(root);
  for (const file of listFiles(root)) {
    const text = readText(file);
    if (text === null) continue;
    const { text: next, count } = replaceText(text, known, nameById, !!side.extra);
    if (!count) continue;
    total += count;
    perFile.push(`${safeRel(relOf(base, file), known)}: ${count}`);
    if (opts.write) {
      const dest = join(backupRoot, relOf(base, file));
      mkdirPrivate(dirname(dest));
      cpSync(file, dest);
      writeFileSync(file, next);
    }
  }
  console.log(`${opts.write ? 'APLICADO' : 'DRY-RUN'}: ${total} substituicao(oes) em ${perFile.length} arquivo(s)`);
  perFile.forEach((l) => console.log(`  ${l}`));
  const vnames = Object.keys(newVars);
  const secretNames = [...new Set([...nameById.values()].filter((n) => n.startsWith('AC_SECRET_')))];
  console.log(`variaveis novas (${vnames.length}): ${vnames.join(', ') || '-'}`);
  if (secretNames.length) console.log(`segredos marcados como {{AC_SECRET_*}} (o acs recusa instalar; troque por leitura de env): ${secretNames.join(', ')}`);
  if (!opts.write) { console.log('\nNada foi alterado. Rode de novo com --write para aplicar (backup automatico).'); return 0; }
  if (vnames.length) writePrivate(opts.vars, `${JSON.stringify({ ...stored, ...newVars }, null, 2)}\n`);
  rmSync(sidecarFile(), { force: true });
  if (total) console.log(`backup dos originais: ${backupRoot} (contem os valores reais; apague quando o verify passar)`);
  if (vnames.length) console.log(`valores gravados em ${opts.vars} (fora do repo; nunca commite).`);
  console.log('Proximo passo: "verify" e "audit" de novo.');
  return 0;
}

/** Pre-commit: varre o que esta no INDEX (blobs staged), com os valores conhecidos; nao imprime valores. */
function cmdVerifyStaged(root, opts) {
  const names = spawnSync('git', ['-C', root, 'diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'], { encoding: 'utf8', windowsHide: true });
  if (names.status !== 0) throw new Error('nao consegui listar os arquivos staged (o caminho e um repositorio git?)');
  const known = knownVars(opts.vars);
  const findings = [];
  let files = 0;
  for (const f of names.stdout.split('\0').filter(Boolean)) {
    if (BINARY_EXT.test(f) || EXCLUDES.some((x) => f === x || f.startsWith(x.endsWith('/') ? x : `${x}/`))) continue;
    const blob = spawnSync('git', ['-C', root, 'show', `:${f}`], { maxBuffer: 16 * 1024 * 1024, windowsHide: true });
    if (blob.status !== 0 || blob.stdout.length > MAX_BYTES || blob.stdout.subarray(0, 8000).includes(0)) continue;
    let text;
    try { text = UTF8.decode(blob.stdout); } catch { continue; }
    files++;
    const line = lineIndex(text);
    for (const h of scanText(text, known, opts.extra)) findings.push({ file: f, line: line(h.start), kind: h.kind, name: h.base, secret: h.secret });
  }
  console.log(`${files} arquivo(s) staged varridos.`);
  if (!findings.length) return 0;
  console.log(`BLOQUEADO: ${findings.length} achado(s) no que esta staged (valores nao sao impressos):`);
  for (const f of findings.slice(0, 50)) console.log(`  ${f.file}:${f.line}  ${f.kind}  ${f.name ?? ''}`);
  return 1;
}

function cmdVerify(root, opts) {
  if (opts.staged) return cmdVerifyStaged(root, opts);
  const { findings, files, skipped } = scanTree(root, knownVars(opts.vars), opts.extra);
  console.log(`${files} arquivo(s) varridos${skipped.length ? `; ${skipped.length} nao lido(s) (binario/encoding/tamanho): revise com "audit"` : ''}.`);
  if (!findings.length) { console.log('Limpo: nenhum dado pessoal ou segredo encontrado.'); return 0; }
  console.log(`Ainda ha ${findings.length} achado(s):`);
  printFindings(findings);
  return 1;
}

// ---------------------------------------------------------------- audit
const SENSITIVE_FILE = /(?:^|\/)(?:\.env(?:\..+)?|.*\.(?:pem|key|p12|pfx|jks|keystore|har|sqlite3?|db|kdbx)|id_(?:rsa|ed25519|ecdsa)(?:\.pub)?|credentials(?:\..+)?\.json|service-account.*\.json|.*cookies?.*\.(?:txt|json)|vars\.json|scrub-findings\.json|\.npmrc|\.netrc)$/i;
const SAFE_TEMPLATE = /\.(?:example|sample|template|dist)$/i;
const ACTION = {
  term: 'generalizar (nome ficticio coerente; renomear arquivo/id com git mv) | remover | ignorar se for dado real indispensavel',
  secret: 'env (ler variavel de ambiente em runtime) + ROTACIONAR; reescrever historico se commitado',
  pii: 'variavel {{AC_*}} | generalizar (ex.: <usuario>, example.com) | remover | ignorar se falso positivo',
  resource: 'variavel {{AC_*}} | generalizar (ex.: <ID_DO_ARQUIVO>) | ignorar se for publico',
};
const PII_KINDS = new Set(['cpf', 'cnpj', 'email', 'phone-br', 'os-user', 'known-variable', 'known-term']);
const sev = (f) => (f.secret ? 'secret' : PII_KINDS.has(f.kind) ? 'pii' : 'resource');

/** Roda git sem passar valores sensiveis como argumento (ficariam visiveis em `ps`). */
function git(dir, args, maxBuffer = 16 * 1024 * 1024) {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer, windowsHide: true });
  if (r.error) return { ok: false, out: '', error: r.error.code ?? 'erro' };
  return { ok: r.status === 0, out: r.stdout ?? '', error: r.status === 0 ? null : `status ${r.status}` };
}

/** Linhas ADICIONADAS em todo o historico (todas as refs), restrito ao caminho auditado. Nenhum valor vai em argv. */
function historyHits(top, spec, known) {
  // %x1f/%x1e delimitam a mensagem do commit: ela tambem e varrida (nome de cliente em "fix: relatorio da X")
  const args = ['-c', 'core.quotepath=off', 'log', '--all', '-p', '-U0', '--no-color', '--no-ext-diff', '--no-textconv', '--format=%x00%h%x1f%B%x1e'];
  if (spec) args.push('--', spec);
  const r = git(top, args, 512 * 1024 * 1024);
  if (!r.ok) return { error: r.error };
  const map = new Map();
  for (const chunk of r.out.split('\0').slice(1)) {
    const us = chunk.indexOf('\x1f');
    const rs = chunk.indexOf('\x1e', us + 1);
    if (us === -1 || rs === -1) continue;
    const hash = chunk.slice(0, us).trim();
    const lines = chunk.slice(rs + 1).split('\n');
    // linhas adicionadas + caminhos que o commit criou ou renomeou (o nome do arquivo tambem fica no historico)
    const paths = lines.filter((l) => l.startsWith('+++ b/') || l.startsWith('rename to ') || l.startsWith('copy to ')).map((l) => l.replace(/^(?:\+\+\+ b\/|rename to |copy to )/, ''));
    const added = [chunk.slice(us + 1, rs), ...paths, ...lines.filter((l) => l.startsWith('+') && !l.startsWith('+++ ')).map((l) => l.slice(1))].join('\n');
    if (!added.trim()) continue;
    for (const h of scanText(added, known)) {
      const key = `${h.kind}\0${h.value}`;
      let f = map.get(key);
      if (!f) map.set(key, (f = { id: idOf(h.kind, h.value), kind: h.kind, secret: h.secret, value: h.value, commits: new Set() }));
      f.commits.add(hash);
    }
  }
  return { hits: [...map.values()] };
}

/** Placeholders {{AC_*}} nao escapados (barras em pares, como o render do acs). */
function placeholdersIn(text) {
  const out = [];
  for (const m of text.matchAll(/(\\*)\{\{(AC_[A-Z][A-Z0-9_]*)\}\}/g)) if (m[1].length % 2 === 0) out.push(m[2]);
  return out;
}

export function audit(root, known = {}) {
  const base = baseOf(root);
  const { findings, files, skipped } = scanTree(root, known, true);
  const checks = [];
  const add = (id, title, status, items = [], note = '') => checks.push({ id, title, status, items, note });
  const asItems = (list) => list.map((f) => ({ id: f.id, kind: f.kind, name: f.suggested, count: f.locations.length, value: mask(f.value, f.secret, f.kind), where: where(f), action: f.kind === 'known-term' ? ACTION.term : ACTION[sev(f)] }));

  const secrets = findings.filter((f) => sev(f) === 'secret');
  const pii = findings.filter((f) => sev(f) === 'pii');
  const resources = findings.filter((f) => sev(f) === 'resource');
  add('secrets', 'Segredos no conteudo (tokens, chaves, senhas)', secrets.length ? 'FAIL' : 'PASS', asItems(secrets));
  add('pii', 'Dados pessoais no conteudo (CPF, CNPJ, e-mail, telefone, usuario do SO, valores ja definidos como variavel, termos do --terms)', pii.length ? 'FAIL' : 'PASS', asItems(pii));
  add('resources', 'Recursos pessoais (IDs de Google/Notion, conta AWS, hosts internos, IPs)', resources.length ? 'WARN' : 'PASS', asItems(resources), 'Podem ser publicos; confirme caso a caso.');

  const all = listFiles(root);
  const relPosix = (f) => relOf(base, f).split(sep).join('/');

  // placeholders: AC_SECRET_* bloqueia o acs; sem valor = falta definir ou era para estar escapado (\{{...}})
  const ph = new Map();
  for (const f of all) {
    const text = readText(f);
    if (text === null) continue;
    for (const n of placeholdersIn(text)) ph.set(n, [...(ph.get(n) ?? []), safeRel(relPosix(f), known)]);
  }
  const phItems = [];
  let phFail = false;
  for (const [n, at] of [...ph].sort()) {
    const w = [...new Set(at)].slice(0, 3).join(', ');
    if (n.startsWith('AC_SECRET_')) { phFail = true; phItems.push({ kind: 'secret-placeholder', name: n, where: w, action: 'trocar por leitura de variavel de ambiente (process.env.X, $env:X, $X); o acs recusa instalar' }); }
    else if (known[n] === undefined) phItems.push({ kind: 'missing-var', name: n, where: w, action: 'definir com "set" ou, se for documentacao, escapar com barra antes das chaves' });
  }
  add('placeholders', 'Placeholders {{AC_*}}: segredos e variaveis sem valor', phFail ? 'FAIL' : phItems.length ? 'WARN' : 'PASS', phItems);

  const fileItems = [];
  for (const f of all) {
    const rel = relPosix(f);
    if (SENSITIVE_FILE.test(rel) && !SAFE_TEMPLATE.test(rel)) fileItems.push({ kind: 'file', where: safeRel(rel, known), action: 'remover do repo + .gitignore; rotacionar se ja foi commitado' });
    else if (scanText(rel, known).length) fileItems.push({ kind: 'path', where: safeRel(rel, known), action: 'renomear (o nome do arquivo/pasta contem dado pessoal)' });
  }
  add('files', 'Arquivos sensiveis pelo nome (.env, chaves, credenciais, HAR, cookies, bancos locais) ou com dado pessoal no caminho', fileItems.length ? 'FAIL' : 'PASS', fileItems);

  add('unscanned', 'Arquivos que o scan de texto nao le (binarios, PDFs, planilhas, imagens, UTF-16/ANSI, >2 MB)', skipped.length ? 'WARN' : 'PASS', skipped.map((s) => ({ kind: s.reason, where: s.file, action: 'abrir e revisar a mao (metadados, prints, abas ocultas); converter para UTF-8 se for script' })));

  const top = git(base, ['rev-parse', '--show-toplevel']);
  if (!top.ok) {
    add('git', 'Git: .gitignore, hook e historico', 'WARN', [], top.error === 'ENOENT' ? 'git nao encontrado: historico nao auditado.' : 'Pasta fora de um repositorio git: historico nao auditado.');
  } else {
    const topDir = top.out.trim();
    const gitItems = [];
    const notIgnored = ['.env', 'x.pem', 'x.key'].filter((p) => !git(topDir, ['check-ignore', '-q', '--no-index', p]).ok);
    if (notIgnored.length) gitItems.push({ kind: 'gitignore', where: '.gitignore', action: `ignorar: ${notIgnored.map((p) => p.replace(/^x/, '*')).join(' ')}` });
    const hooks = git(topDir, ['rev-parse', '--git-path', 'hooks']);
    if (!hooks.ok || !existsSync(resolve(topDir, hooks.out.trim(), 'pre-commit'))) gitItems.push({ kind: 'hook', where: 'pre-commit', action: 'instalar hook que roda a varredura (ex.: scripts/scan.sh --staged ou gitleaks)' });
    add('git-config', 'Git: .gitignore cobre segredos e ha hook de pre-commit', gitItems.length ? 'WARN' : 'PASS', gitItems);

    let spec = '';
    try { spec = relative(realpathSync(topDir), realpathSync(root)).split(sep).join('/'); } catch { /* usa o repo todo */ }
    const hist = historyHits(topDir, spec.startsWith('..') ? '' : spec, known);
    if (hist.error) {
      add('history', 'Historico do git (todas as refs) contem dado sensivel', 'WARN', [], `Nao consegui ler o historico (${hist.error}); rode gitleaks ou "git log -p" a mao.`);
    } else {
      const now = new Set(findings.map((f) => f.id));
      const items = hist.hits.map((h) => ({
        id: h.id, kind: h.kind, count: h.commits.size, value: mask(h.value, h.secret, h.kind),
        where: `commits ${[...h.commits].slice(0, 3).join(' ')}${h.commits.size > 3 ? ' ...' : ''}${now.has(h.id) ? '' : ' (ja saiu dos arquivos atuais)'}`,
        action: h.secret ? 'ROTACIONAR + reescrever historico (git filter-repo --replace-text / BFG) antes de publicar' : 'reescrever historico antes de publicar (ou aceitar conscientemente)',
      }));
      add('history', 'Historico do git (todas as refs) contem dado sensivel', items.length ? 'FAIL' : 'PASS', items, 'Linhas adicionadas, nomes de arquivo criados/renomeados e mensagens de commit; merges e blobs fora do caminho auditado nao entram.');
    }

    const emails = [...new Set(git(topDir, ['log', '--all', '--format=%ae%n%ce']).out.split('\n').filter(Boolean))].filter((e) => !/noreply/i.test(e));
    add('authors', 'E-mails de autor/committer no historico (ficam publicos se o repo virar publico)', emails.length ? 'WARN' : 'PASS', emails.map((e) => ({ kind: 'author', value: mask(e, false), action: 'usar e-mail noreply do provedor (git config user.email) ou reescrever autoria' })));
  }
  add('manual', 'Revisao de contexto pelo agente (regex nao ve)', 'WARN', [], 'Leia os arquivos procurando: nomes de pessoas/empresas (passe-os em --terms para varrer conteudo, nomes de arquivo e historico), familiares, cidade natal, enderecos, datas de nascimento, IDs de pedido/fila/ticket, URLs com slug pessoal, ids/enums/chaves com nome real, placeholders derivados de nome real (dominio ficticio que lembra a empresa), testes que leem dado real e cravam valores, texto de PDFs/imagens (extraia e varra), exemplos copiados de conversas reais, nomes de pastas pessoais, prints. Para cada um: "set AC_NOME" (valor pelo stdin) e "audit" de novo, ou generalize o texto.');
  return { checks, findings, files };
}

function cmdAudit(root, opts) {
  const { checks, findings, files } = audit(root, knownVars(opts.vars));
  saveSidecar(root, findings, true);
  const fail = checks.filter((c) => c.status === 'FAIL').length;
  const warn = checks.filter((c) => c.status === 'WARN').length;
  if (opts.json) {
    console.log(JSON.stringify({ root, files, summary: { fail, warn, pass: checks.length - fail - warn }, checks }, null, 2));
  } else {
    console.log(`AUDITORIA de ${root} (${files} arquivo(s) de texto)\n`);
    for (const c of checks) {
      console.log(`[${c.status}] ${c.id}: ${c.title}`);
      if (c.note) console.log(`       ${c.note}`);
      for (const it of c.items.slice(0, 25)) {
        const bits = [it.id, it.kind, it.name, it.count ? `x${it.count}` : '', it.value, it.where].filter(Boolean).join('  ');
        console.log(`       - ${bits}`);
        if (it.action) console.log(`         acao: ${it.action}`);
      }
      if (c.items.length > 25) console.log(`       ... +${c.items.length - 25} (use --json)`);
    }
    console.log(`\nResumo: ${fail} FAIL, ${warn} WARN, ${checks.length - fail - warn} PASS.`);
    if (findings.length) console.log(`Valores reais ficam so em ${sidecarFile()} (permissao 600); nunca os imprima. Decida a acao de cada item; "apply --ids ..." so para o que vira variavel.`);
  }
  return fail ? 1 : 0;
}

function readStdin() {
  return readFileSync(0, 'utf8').replace(/^\uFEFF/, '').replace(/[ \t]*\r?\n$/, '');
}

export function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      vars: { type: 'string' },
      name: { type: 'string', multiple: true, default: [] },
      only: { type: 'string' },
      ids: { type: 'string' },
      skip: { type: 'string' },
      write: { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      extra: { type: 'boolean', default: false },
      staged: { type: 'boolean', default: false },
      force: { type: 'boolean', default: false },
      exclude: { type: 'string', multiple: true, default: [] },
      terms: { type: 'string' },
    },
  });
  const [cmd, arg] = positionals;
  const opts = { vars: values.vars ?? varsFile(), name: values.name, only: values.only, ids: values.ids, skip: values.skip, write: values.write, json: values.json, extra: values.extra, staged: values.staged };
  EXCLUDES = loadExcludes(resolve(arg ?? '.'), values.exclude);
  setTerms(loadTerms(values.terms, resolve(arg ?? '.')));
  switch (cmd) {
    case 'audit': return cmdAudit(resolve(arg ?? '.'), opts);
    case 'scan': return cmdScan(resolve(arg ?? '.'), opts);
    case 'apply': return cmdApply(resolve(arg ?? '.'), opts);
    case 'verify': return cmdVerify(resolve(arg ?? '.'), opts);
    case 'vars': {
      const names = Object.keys(loadVars(opts.vars)).sort();
      console.log(`${opts.vars}\n${names.length ? names.join('\n') : '(nenhuma variavel definida)'}`);
      return 0;
    }
    case 'set': {
      if (!arg || !NAME_RE.test(arg)) throw new Error('uso: echo "valor" | scrub.mjs set AC_NOME');
      if (arg.startsWith('AC_SECRET_')) throw new Error('segredos nao entram em vars.json: use variavel de ambiente.');
      if (arg.startsWith('AC_SKILLS_')) throw new Error('AC_SKILLS_* e reservado ao proprio acs.');
      const value = readStdin();
      const bad = valueProblem(value);
      if (bad) throw new Error(bad);
      const cur = loadVars(opts.vars);
      if (cur[arg] !== undefined && cur[arg] !== value && !values.force) throw new Error(`${arg} ja tem outro valor; confirme e use --force para sobrescrever`);
      writePrivate(opts.vars, `${JSON.stringify({ ...cur, [arg]: value }, null, 2)}\n`);
      console.log(`${arg} gravada em ${opts.vars}${value.length < 3 ? ' (aviso: menos de 3 caracteres, nao sera procurada)' : ''}`);
      return 0;
    }
    default:
      console.log('uso: scrub.mjs <audit|scan|apply|verify|vars|set> [caminho] [--json] [--extra] [--write] [--ids a,b] [--skip a,b] [--only tipos] [--name id=AC_X] [--vars arquivo] [--exclude caminho] [--terms arquivo.json] [--staged (verify)] [--force (set)]');
      return cmd ? 2 : 0;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    process.exit(main(process.argv.slice(2)));
  } catch (e) {
    console.error(`erro: ${e.message}`);
    process.exit(1);
  }
}
