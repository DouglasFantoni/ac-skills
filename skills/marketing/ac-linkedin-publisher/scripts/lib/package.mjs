// Pacote pronto para colar: confere a pagina no ar, baixa a imagem e grava os arquivos.
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { blocked } from './errors.mjs';
import { extractArticle } from './extract.mjs';
import { get } from './net.mjs';
import { writeFile } from './state.mjs';

const IMAGE_MAX = 8 * 1024 * 1024;

/** {ext, width?, height?} pelos bytes; null se nao for imagem aceita. */
export function imageInfo(buf) {
  const ascii = (a, b) => buf.toString('latin1', a, b);
  if (ascii(0, 8) === '\x89PNG\r\n\x1a\n' && buf.length >= 24) return { ext: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (/^GIF8[79]a/.test(ascii(0, 6)) && buf.length >= 10) return { ext: 'gif', width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { ext: 'webp' };
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < buf.length && buf[i] === 0xff; i += 2 + buf.readUInt16BE(i + 2)) {
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { ext: 'jpg', width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
  }
  return { ext: 'jpg' };
}

function imageWarnings({ width, height }) {
  if (!width || !height) return ['não consegui ler as dimensões da imagem'];
  const ok = width >= 1200 && Math.abs(width / height - 1.91) < 0.05;
  return ok ? [] : [`imagem ${width}x${height}; o recomendado é 1200x627`];
}

/** Confere que o artigo no ar e o mesmo que foi extraido e baixa a og:image. */
export async function verifyLive(source, config, fetchImpl, now) {
  const opts = { allowedHosts: config.allowedHosts, fetchImpl };
  const page = await get(source.canonical, opts);
  const live = extractArticle(page.body.toString('utf8'), page.url, now);
  if (live.sha256 !== source.sha256) throw blocked('o artigo mudou desde o extract: rode extract, lint e a revisão de novo');
  if (!live.ogTitle) throw blocked('página no ar sem og:title');
  if (!live.ogImage) throw blocked('página no ar sem og:image');
  const { body } = await get(live.ogImage, { ...opts, maxBytes: IMAGE_MAX });
  const info = imageInfo(body);
  if (!info) throw blocked('og:image não é PNG, JPEG, GIF nem WebP');
  return { image: body, info, warnings: imageWarnings(info) };
}

const checklist = ({ run, rendered, utm, info, warnings, next }) => `# Checklist de publicação

Quem publica é você, na sua conta. A skill não posta.

${next ? `- [ ] Espere até ${next.toISOString().slice(0, 16)}Z (cadência configurada)\n` : ''}- [ ] Colar \`post.txt\` no LinkedIn sem editar (mudou o texto? volte ao lint)
- [ ] Anexar \`image.${info.ext}\` e colar \`alt.txt\` como texto alternativo
- [ ] Conferir se a primeira linha aparece inteira antes do "ver mais"
${rendered.comment ? '- [ ] Logo depois, publicar `first-comment.txt` como primeiro comentário\n' : '- [ ] Conferir se o link abre o artigo certo\n'}- [ ] Responder você mesmo aos comentários
- [ ] Registrar: \`published ${run.name} --url <url do post>\` (mudou o texto na hora? salve o publicado e acrescente \`--final <arquivo>\`)
- [ ] Depois de alguns dias: \`metrics ${run.name} --impressions N --reactions N --comments N --sessions N\`
  Sessões: no analytics do blog, filtre \`utm_source=${utm.get('utm_source')}\` e \`utm_campaign=${utm.get('utm_campaign')}\`
${warnings.map((w) => `\nAviso: ${w}\n`).join('')}`;

export function writePackage(run, rendered, live, next) {
  const dir = run.file('package');
  rmSync(dir, { recursive: true, force: true });
  const files = {
    'post.txt': rendered.post,
    ...(rendered.comment && { 'first-comment.txt': rendered.comment }),
    [`image.${live.info.ext}`]: live.image,
    'alt.txt': rendered.altText,
    'checklist.md': checklist({ run, rendered, utm: new URL(rendered.link).searchParams, ...live, next }),
  };
  for (const [name, content] of Object.entries(files)) writeFile(join(dir, name), content);
  return { dir, files: Object.keys(files) };
}
