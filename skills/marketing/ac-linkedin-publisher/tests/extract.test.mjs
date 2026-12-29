import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractArticle } from '../scripts/lib/extract.mjs';
import { HTML, NOW, RUNS, URLS, fakeFetch, redirect, workspace } from './helpers.mjs';

const pt = extractArticle(HTML.pt, URLS.pt, NOW);
const en = extractArticle(HTML.en, URLS.en, NOW);
const byType = (s, t) => s.blocks.filter((b) => b.type === t).map((b) => b.text);

test('preserva a introdução antes do primeiro subtítulo', () => {
  assert.match(pt.blocks[2].text, /^Toda biblioteca de HTTP.*introdução vem antes/);
  assert.match(en.blocks[2].text, /comes before any heading/);
});

test('comentário dentro de código não vira heading e código não gera fatos', () => {
  assert.deepEqual(byType(pt, 'h2'), ['O que os dados mostram', 'Uma política para começar', 'O que não se sabe']);
  assert.equal(byType(pt, 'code')[0], '# isto e um comentario, nao um heading\nmax_retries = 77');
  assert.ok(![...pt.facts, ...en.facts].some((f) => f.value === 77));
});

test('linhas de tabela, listas aninhadas e texto após <br> ficam', () => {
  assert.deepEqual(byType(pt, 'row')[2], 'Cobrança | Só com chave de idempotência | 1 tentativa');
  assert.deepEqual(byType(pt, 'li'), ['Meça a taxa de retry antes de mexer.', 'Defina um orçamento de 10% do tráfego:', 'corte acima disso']);
  assert.match(pt.blocks.at(-1).text, /mesmo sistema\. O limite certo/);
});

test('deixa de fora navegação, compartilhamento, tags e rodapé', () => {
  const all = pt.blocks.map((b) => b.text).join('\n');
  assert.doesNotMatch(all, /WhatsApp|Copiar link|Rodapé|^Arquitetura$/m);
  assert.deepEqual(pt.links.map((l) => l.url), ['https://estudo.example.org/retries']);
  assert.equal(pt.links[0].text, 'estudo com 31.073 incidentes');
});

test('metadados, traduções e fatos com bloco e atribuição', () => {
  assert.equal(pt.lang, 'pt');
  assert.equal(en.lang, 'en');
  assert.equal(pt.canonical, URLS.pt);
  assert.equal(pt.ogImage, 'https://cdn.example.com/uploads/capa.png');
  assert.deepEqual(pt.tags, ['Arquitetura', 'Confiabilidade']);
  assert.deepEqual(pt.alternates.map((a) => a.lang), ['pt', 'en-US']);
  const fact = pt.facts.find((f) => f.raw === '41,0%');
  assert.deepEqual([fact.kind, fact.value, fact.block, fact.attributed], ['percent', 41, 'b5', true]);
  assert.ok(pt.facts.some((f) => f.kind === 'date' && f.value === '2025-10-28'));
  assert.ok(pt.facts.some((f) => f.kind === 'currency' && f.value === 3500 && f.currency === 'BRL'));
});

test('parágrafo solto em div e tags sem fechamento não se perdem', () => {
  const s = extractArticle(HTML.pt.replace(/<div class="content">/, '<div class="content">Texto solto na div<p>aberto sem fechar<p>outro'), URLS.pt, NOW);
  const all = s.blocks.map((b) => b.text);
  for (const t of ['Texto solto na div', 'aberto sem fechar', 'outro']) assert.ok(all.includes(t), t);
});

test('falha fechada: não artigo, canonical, rascunho', () => {
  const cases = [
    { html: HTML.pt.replace(/<script type="application\/ld\+json">.*?<\/script>/s, '').replace('content="article"', 'content="website"'), message: /não é um artigo/ },
    { html: HTML.pt.replace(/<link rel="canonical"[^>]*>/, ''), message: /sem link canonical/ },
    { html: HTML.pt.replace(`rel="canonical" href="${URLS.pt}"`, `rel="canonical" href="${URLS.pt}-outro"`), message: /canonical diferente/ },
    { html: HTML.pt.replace('<head>', '<head><meta name="robots" content="noindex"/>'), message: /rascunho/ },
    { html: HTML.pt.replaceAll('2026-03-10', '2027-03-10'), message: /rascunho/ },
    { html: HTML.pt.replace('<article', '<div').replace('</article>', '</div>'), message: /sem <article>/ },
    { html: HTML.pt.slice(0, HTML.pt.indexOf('O que n&atilde;o se sabe')), message: /página cortada/ },
  ];
  for (const { html, message } of cases) assert.throws(() => extractArticle(html, URLS.pt, NOW), (e) => message.test(e.message) && e.code === 3);
});

test('rede: host fora da lista, http, redirect para fora e página enorme são bloqueados', async (t) => {
  const ws = workspace();
  t.after(ws.close);
  assert.equal((await ws.li('extract', 'https://evil.example.net/pt/posts/x')).exit, 3);
  assert.match((await ws.li('extract', URLS.pt.replace('https', 'http'))).error, /só https/);
  ws.fetchImpl = fakeFetch({ [URLS.pt]: redirect('https://evil.example.net/') });
  assert.match((await ws.li('extract', URLS.pt)).error, /host fora de allowedHosts/);
  ws.fetchImpl = fakeFetch({ [URLS.pt]: 'x'.repeat(4 * 1024 * 1024) });
  assert.match((await ws.li('extract', URLS.pt)).error, /maior que/);
  ws.fetchImpl = fakeFetch({ [URLS.pt]: redirect(URLS.pt) });
  assert.match((await ws.li('extract', URLS.pt)).error, /redirects demais/);
  ws.fetchImpl = async () => { throw new TypeError('offline'); };
  assert.equal((await ws.li('extract', URLS.pt)).exit, 1);
});

test('extract --html funciona sem rede; nome do run não vira caminho', async (t) => {
  const ws = workspace({ fetchImpl: async () => { throw new Error('não deveria usar rede'); } });
  t.after(ws.close);
  ws.write('a.html', HTML.pt);
  const r = await ws.li('extract', '--html', ws.file('a.html'), '--url', URLS.pt);
  assert.deepEqual([r.exit, r.run], [0, RUNS.pt]);
  assert.equal((await ws.li('lint', '../../etc--pt')).exit, 1);
  assert.equal((await ws.li('extract', '--html', ws.file('a.html'))).exit, 1);
});

test('HTML hostil falha rápido em vez de travar', () => {
  for (const piece of ['<a "', '<div>']) assert.throws(() => extractArticle(piece.repeat(200_000), URLS.pt, NOW), /malformado|aninhado/);
});

test('texto escondido do leitor não vira bloco nem fato', () => {
  const hidden = ['style="display: none"', 'aria-hidden="true"', 'style="font-size:0"', 'hidden', 'class="sr-only"'].map((a) => `<p ${a}>São 97% escondidos</p>`).join('');
  const s = extractArticle(HTML.pt.replace('<h2>O que os dados', `${hidden}<p style="opacity:0.9">Visível</p><h2>O que os dados`), URLS.pt, NOW);
  assert.ok(!s.facts.some((f) => f.value === 97));
  assert.ok(s.blocks.some((b) => b.text === 'Visível'));
});
