// draft.json + source.json -> texto final. A URL e sempre montada aqui, nunca pela IA.
import { basename } from 'node:path';
import { RULES } from './data.mjs';
import { norm, sentences, sha256 } from './text.mjs';

export const LINK_TOKEN = '{{LINK}}';

export function trackedUrl(source, config, placement, runName) {
  const u = new URL(source.canonical);
  u.searchParams.set('utm_source', config.utm.source);
  u.searchParams.set('utm_medium', config.utm.medium);
  u.searchParams.set('utm_campaign', config.utm.campaign || basename(runName).replace(/--[a-z]{2}$/, ''));
  u.searchParams.set('utm_content', placement);
  return u.href;
}

const COMMENT_LEAD = { pt: 'Artigo completo:', en: 'Full article:' };
const lf = (s) => s.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim();

/** {post, comment, altText, link, prose, hash}. `prose` e o post sem a URL, para os gates de texto. */
export function render(draft, source, config, runName) {
  const link = trackedUrl(source, config, draft.linkPlacement, runName);
  const tags = draft.hashtags.map((t) => `#${t.replace(/^#/, '')}`).join(' ');
  const template = [draft.chosenHook, draft.body, tags].map(lf).filter(Boolean).join('\n\n');
  const post = template.replaceAll(LINK_TOKEN, () => link);
  const comment = draft.linkPlacement === 'comment' ? `${COMMENT_LEAD[source.lang]} ${link}` : '';
  const altText = norm(draft.altText);
  // o hash cobre tudo que vai ao ar e a versao do artigo que foi conferida
  const hash = sha256(JSON.stringify([post, comment, altText, source.sha256]));
  return { post, comment, altText, link, prose: template.replaceAll(LINK_TOKEN, ''), hash };
}

/** So o preview mostra o codigo; ele nao e o comeco do hash, que aparece em outros arquivos. */
export const approvalCode = (hash) => sha256(`approve:${hash}`).slice(0, 8);

/** Problemas de forma do draft; com qualquer um, nao da para renderizar. */
export function draftProblems(d, source) {
  const out = [];
  if (typeof d !== 'object' || d === null || Array.isArray(d)) return ['draft.json precisa ser um objeto'];
  for (const k of ['lang', 'angle', 'hookTemplate', 'chosenHook', 'body', 'altText', 'authorLine']) if (typeof d[k] !== 'string') out.push(`${k} precisa ser texto`);
  for (const k of ['angle', 'chosenHook', 'body']) if (typeof d[k] === 'string' && !d[k].trim()) out.push(`${k} está vazio`);
  if (!Array.isArray(d.hooks) || d.hooks.some((h) => typeof h !== 'string')) out.push('hooks precisa ser lista de textos');
  if (!Array.isArray(d.hashtags) || d.hashtags.some((h) => typeof h !== 'string' || !/^#?[\p{L}\p{N}_]+$/u.test(h))) out.push('hashtags precisa ser lista de palavras sem espaço');
  if (!['body', 'comment'].includes(d.linkPlacement)) out.push('linkPlacement aceita body ou comment');
  if (d.lang !== source.lang) out.push(`lang do draft (${d.lang}) difere do artigo (${source.lang})`);
  const { maxSentences, maxChars } = RULES['author-line'];
  if (typeof d.authorLine === 'string' && (d.authorLine.length > maxChars || sentences(d.authorLine).length > maxSentences)) out.push(`authorLine aceita até ${maxSentences} frases e ${maxChars} caracteres`);
  if (!Array.isArray(d.claims) || d.claims.some((c) => typeof c?.text !== 'string' || !['article', 'author', 'opinion'].includes(c.kind))) out.push('claims precisa ser lista de {text, kind: article|author|opinion, evidence}');
  return out;
}
