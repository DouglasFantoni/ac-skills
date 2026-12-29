// Ambiente isolado para os testes: pasta de estado temporaria, rede falsa e relogio fixo.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../scripts/lib/cli.mjs';
import { readJson } from '../scripts/lib/state.mjs';

export const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
export const NOW = new Date('2026-03-12T12:00:00Z');
export const URLS = { pt: 'https://blog.example.com/pt/posts/retry-precisa-de-orcamento', en: 'https://blog.example.com/en-US/posts/retries-need-a-budget' };
export const RUNS = { pt: 'retry-precisa-de-orcamento--pt', en: 'retries-need-a-budget--en' };
export const HTML = { pt: fixture('artigo-pt.html'), en: fixture('article-en.html') };

/** Cabecalho PNG com as dimensoes dadas: basta para a leitura de tamanho. */
export function png(width = 1200, height = 627) {
  const b = Buffer.alloc(33);
  b.write('\x89PNG\r\n\x1a\n', 'latin1');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

const response = (body, status = 200, headers = {}) => new Response(body, { status, headers });
/** Paginas padrao do blog falso; `over` troca ou acrescenta. Valor: corpo ou () => Response. */
export function fakeFetch(over = {}) {
  const pages = {
    'https://blog.example.com/sitemap.xml': fixture('sitemap.xml'),
    [URLS.pt]: HTML.pt,
    [URLS.en]: HTML.en,
    'https://cdn.example.com/uploads/capa.png': png(),
    ...over,
  };
  return async (url) => {
    const page = pages[url];
    if (page === undefined) return response('nada', 404);
    return typeof page === 'function' ? page() : response(page);
  };
}
export const redirect = (location) => () => response(null, 302, { location });

export const DRAFTS = {
  pt: {
    lang: 'pt',
    angle: 'retry é decisão de custo, não de resiliência',
    hookTemplate: 'custo-escondido',
    hooks: ['Retry tem um custo que quase não aparece: ele multiplica a carga na pior hora.', 'Um orçamento de 10% resolve mais incidentes que uma biblioteca nova.', 'Cobrança e leitura não merecem a mesma regra.'],
    chosenHook: 'Retry tem um custo que quase não aparece: ele multiplica a carga na pior hora.',
    body: [
      'Um estudo com 31.073 incidentes encontrou retries em 41% das quedas em cascata. Isso é correlação: não prova que o retry causou a queda, mas mostra onde olhar primeiro.',
      'A alternativa mais comum é aumentar o número de tentativas e torcer. Eu acho melhor tratar retry como orçamento: até 10% do tráfego, e corte acima disso. O serviço perde algumas requisições e continua de pé.',
      'Nem toda chamada merece a mesma regra. Leitura idempotente aceita repetição sem drama. Cobrança só repete com chave de idempotência, porque o erro ali custa dinheiro de alguém.',
      'O limite certo depende de quanto custa falhar, e nenhuma fonte que o artigo cita compara orçamentos diferentes no mesmo sistema. Vale medir a própria taxa antes de escolher.',
      'A tabela por tipo de chamada está no artigo: {{LINK}}',
    ].join('\n\n'),
    linkPlacement: 'body',
    hashtags: ['Arquitetura'],
    altText: 'Capa do artigo sobre orçamento de retry',
    claims: [{ text: 'retries em 41% das quedas em cascata', kind: 'article', evidence: { block: 'b5', quote: 'retries em 41,0% das quedas em cascata' } }],
    authorLine: 'O serviço perde algumas requisições e continua de pé.',
    authorLineSource: 'user',
  },
  en: {
    lang: 'en',
    angle: 'retries are a cost decision, not a resilience feature',
    hookTemplate: 'custo-escondido',
    hooks: ['Retries have a cost that rarely shows up: they multiply load at the worst moment.', 'A 10% budget prevents more outages than a new library.', 'Reads and charges do not deserve the same rule.'],
    chosenHook: 'Retries have a cost that rarely shows up: they multiply load at the worst moment.',
    body: [
      'A study of 31,073 incidents found retries in 41% of cascading outages. That is a correlation: it does not prove the retry caused the outage, but it tells you where to look first.',
      'The common alternative is to raise the number of attempts and hope. I think a budget works better: up to 10% of traffic, then stop. The service drops some requests and stays up.',
      'Not every call deserves the same rule. An idempotent read can repeat without drama. A charge should repeat only with an idempotency key, because a mistake there costs someone money.',
      'The right limit depends on the price of failing, and none of the cited sources compares budgets inside one system. It is worth measuring the current rate before choosing.',
      'The table by type of call is in the article: {{LINK}}',
    ].join('\n\n'),
    linkPlacement: 'body',
    hashtags: ['Architecture'],
    altText: 'Cover of the article about retry budgets',
    claims: [{ text: 'retries in 41% of cascading outages', kind: 'article', evidence: { block: 'b5', quote: 'retries in 41.0% of cascading outages' } }],
    authorLine: 'The service drops some requests and stays up.',
    authorLineSource: 'user',
  },
};

export const CONFIG = {
  blogUrl: 'https://blog.example.com',
  allowedHosts: ['blog.example.com', 'cdn.example.com'],
  keywords: ['idempotência', 'idempotent', 'arquitetura'],
  blockedTerms: ['Empresa Fictícia'],
};

/** Cria a pasta de estado e devolve atalhos. Lembre de chamar close(). */
export function workspace({ config = {}, fetchImpl = fakeFetch(), now = NOW } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'ac-li-'));
  const previous = process.env.LINKEDIN_PUBLISHER_HOME;
  process.env.LINKEDIN_PUBLISHER_HOME = dir;
  const ws = {
    dir,
    file: (...p) => join(dir, ...p),
    write: (name, content) => writeFileSync(join(dir, name), typeof content === 'string' ? content : JSON.stringify(content)),
    /** Roda em --json e devolve o objeto impresso. */
    async li(...args) {
      let out = '';
      const deps = { fetchImpl: ws.fetchImpl, now: ws.now, interactive: false, print: (s) => { out += s; } };
      const exit = await main([...args, '--json'], deps);
      return { ...JSON.parse(out), exit };
    },
    async text(...args) {
      let out = '';
      const exit = await main(args, { fetchImpl: ws.fetchImpl, now: ws.now, interactive: false, print: (s) => { out += `${s}\n`; }, ...ws.deps });
      return { exit, out };
    },
    draft: (lang, change = {}) => ws.write(join('runs', RUNS[lang], 'draft.json'), { ...DRAFTS[lang], ...change }),
    /** extract + draft valido (com mudancas). */
    async prepare(lang, change) {
      await ws.li('extract', URLS[lang]);
      ws.draft(lang, change);
    },
    async review(lang, change = {}) {
      const { hash } = await ws.li('review-pack', RUNS[lang]);
      const quote = lang === 'pt' ? 'Isso é correlação' : 'That is a correlation';
      const ids = ['gancho-honesto', 'uma-ideia', 'senioridade', 'fidelidade', 'naturalidade', 'vale-sozinho', 'confidencialidade', 'sem-venda'];
      ws.write(join('runs', RUNS[lang], 'review.json'), { hash, criteria: Object.fromEntries(ids.map((id) => [id, { score: 5, quote }])), findings: [], ...change });
      return ws.li('review-check', RUNS[lang]);
    },
    async approve(lang) {
      const { code } = await ws.li('preview', RUNS[lang]);
      return ws.li('approve', RUNS[lang], '--code', code);
    },
    ledger: () => readFileSync(join(dir, 'ledger.jsonl'), 'utf8').trim().split('\n').map(JSON.parse),
    source: (lang) => readJson(join(dir, 'runs', RUNS[lang], 'source.json')),
    fetchImpl,
    now,
    deps: {},
    close() {
      if (previous === undefined) delete process.env.LINKEDIN_PUBLISHER_HOME;
      else process.env.LINKEDIN_PUBLISHER_HOME = previous;
      rmSync(dir, { recursive: true, force: true });
    },
  };
  ws.write('config.json', { ...CONFIG, ...config });
  return ws;
}
