import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { HOOKS, LEXICON, REVIEW, RULES, lexiconHits } from '../scripts/lib/data.mjs';
import { buildConfig, openRun } from '../scripts/lib/state.mjs';
import { lint } from '../scripts/lib/lint.mjs';
import { readFacts } from '../scripts/lib/extract.mjs';
import { CRITERIA } from '../scripts/lib/review.mjs';
import { CONFIG, DRAFTS, RUNS, NOW, workspace } from './helpers.mjs';

let ws;
before(async () => {
  ws = workspace();
  await ws.prepare('pt');
  await ws.prepare('en');
  ws.write('cv.md', 'Liderei a migração de 12 serviços para filas em 2024.\n');
  ws.write('perfil.json', {
    feitos: ['Reduzi o tempo de build em 35% no monorepo', 'Reduzi custos de nuvem em 60% no ano'],
    metricProvenance: [{ metric: '35%', status: 'confirmed' }, { metric: '60%', status: 'estimated' }],
  });
});
after(() => ws.close());

/** Findings do draft valido com as mudancas. */
function run(lang, change = {}, { config = {}, source = {}, ledger = '' } = {}) {
  ws.write('ledger.jsonl', ledger);
  const r = openRun(RUNS[lang]);
  r.source = { ...r.source, ...source };
  r.read = () => ({ ...DRAFTS[lang], ...change });
  return lint(r, buildConfig({ ...CONFIG, ...config }), NOW);
}
const rulesOf = (result) => result.findings.map((f) => f.rule);
const add = (lang, text) => ({ body: `${text}\n\n${DRAFTS[lang].body}` });
const event = (type, extra) => `${JSON.stringify({ type, at: '2026-03-01T12:00:00.000Z', hash: 'h1', ...extra })}\n`;
const past = (lang, extra = {}, at = '2026-03-01T12:00:00.000Z') =>
  event('prepared', { run: RUNS[lang], canonical: 'https://blog.example.com/x', lang, angle: 'outro assunto', hookTemplate: 'limite', hook: 'Outro gancho', linkPlacement: 'body', text: 'Texto sem relação', ...extra }) + event('published', { at, url: 'https://www.linkedin.com/posts/x' });
const filler = 'Uma frase com oito palavras para ocupar espaço. ';

// regra -> casos que falham: [idioma, mudanca no draft, ambiente]
const FAILS = {
  'source-integrity': [
    ['pt', {}, { source: { blocks: [{ id: 'b1', type: 'p', text: 'Trocado: 97% dos times.' }] } }],
    ['en', {}, { source: { description: 'Now with 97% more.' } }],
  ],
  'draft-shape': [['pt', { claims: null }], ['en', { lang: 'pt' }], ['pt', { hashtags: ['duas palavras'] }], ['pt', { authorLine: 'Uma frase. Outra frase. Mais uma frase.' }], ['en', { authorLine: 'word '.repeat(60) }]],
  'length-max': [['pt', add('pt', filler.repeat(70))], ['en', add('en', 'Some words here. '.repeat(200))]],
  placeholder: [['pt', add('pt', 'São {{seu número}} casos.')], ['en', add('en', '[MY TAKE] goes here')], ['pt', add('pt', 'TODO: revisar')], ['en', add('en', 'TODO check this')], ['pt', add('pt', '{número com fonte} aqui')]],
  'model-residue': [['pt', add('pt', 'Como uma IA, não opino.')], ['en', add('en', 'As an AI, I cannot say. oaicite')], ['en', add('en', 'See turn0search0 for it')]],
  'number-without-source': [['pt', add('pt', 'Caiu 42% no período.')], ['en', add('en', 'It fell 42% overall.')], ['pt', add('pt', 'Foram 41 quedas.')], ['en', add('en', 'It cost $31,073 total.')], ['pt', add('pt', 'Desde 5 de maio de 2020.')], ['pt', add('pt', 'O config tinha 77 tentativas.')],
    ['en', add('en', 'Seventy-three percent agreed.')], ['pt', add('pt', 'Setenta por cento concordam.')], ['en', add('en', 'Eleven teams tried it.')], ['pt', add('pt', 'Foram duzentas e trinta quedas.')],
    ['en', add('en', 'Around ７３% agreed.')], ['en', add('en', 'Top ¹⁹ teams.')], ['pt', add('pt', 'São ٧٣ casos.')], ['en', add('en', 'About 73pct of them.')], ['en', add('en', 'Rule #73 applies.')], ['en', add('en', 'The 73rd rule.')],
    ['en', { altText: 'Chart showing 73% growth' }], ['pt', { hashtags: ['73porcento'] }]],
  'number-word': [['pt', add('pt', 'São sete empresas nisso.')], ['en', add('en', 'It took seven companies.')]],
  'vague-quantity': [['pt', add('pt', 'Mais da metade dos times dobrou o volume.')], ['en', add('en', 'Incidents tripled for dozens of teams.')]],
  'quote-not-literal': [['en', add('en', "It says 'retries always kill services'.")], ['pt', add('pt', 'Diz ‹retry sempre derruba tudo›.')], ['en', add('en', 'It says 「retries always kill services」.')], ['pt', add('pt', 'O texto diz “retry sempre derruba tudo”.')], ['en', add('en', 'It says "retries always kill services".')]],
  'claim-evidence': [
    ['pt', { claims: [{ text: 'x', kind: 'article', evidence: { block: 'b5', quote: 'retries em 90% das quedas' } }] }],
    ['en', { claims: [{ text: 'x', kind: 'article', evidence: { block: 'b3', quote: 'retries in 41.0% of cascading outages' } }] }],
    ['pt', { claims: [{ text: 'Liderei dez times', kind: 'author' }] }],
  ],
  'invented-experience': [
    ['pt', add('pt', 'Eu liderei essa mudança.')], ['en', add('en', 'We cut the queue in half.')], ['en', add('en', 'My team saw it happen.')], ['pt', add('pt', 'Na minha equipe isso já aconteceu.')], ['en', add('en', 'I’ve built this before.')],
    ['pt', { ...add('pt', 'Liderei a mudança toda.'), authorLine: 'Liderei a mudança toda.', authorLineSource: 'ai' }],
    // prova verdadeira de outra frase nao cobre esta
    ['pt', { ...add('pt', 'Liderei a compra da empresa.'), claims: [{ text: 'Liderei a migração de 12 serviços', kind: 'author', evidence: { factsFile: 'cv.md', quote: 'Liderei a migração de 12 serviços' } }] }, { config: { factsFiles: ['cv.md'] } }],
  ],
  'blocked-term': [['pt', add('pt', 'Aconteceu na EMPRESA FICTICIA.')], ['en', add('en', 'It happened at empresa-fictícia.')], ['pt', { hashtags: ['EmpresaFicticia'] }], ['pt', { altText: 'Logo da Empresa Fictícia' }], ['pt', add('pt', 'Na Ｅｍｐｒｅｓａ Fictícia.')], ['pt', add('pt', 'Na E.m.p.r.e.s.a Fictícia.')], ['pt', add('pt', 'Na E m p r e s a Fictícia.')]],
  'job-seeking': [['pt', add('pt', 'Estou em busca de novas oportunidades.')], ['en', add('en', 'I’m looking for a new role.')], ['pt', { hashtags: ['OpenToWork'] }], ...['Open-to-work.', 'Open for new opportunities.', 'Available for senior roles from January.', 'Looking for remote senior positions.', 'I am job hunting.', 'Hiring a tech lead? Let us talk.'].map((t) => ['en', add('en', t)]), ...['Procuro vaga de tech lead.', 'Estou à procura de uma nova oportunidade.', 'Busco novos desafios.', 'Avaliando novas oportunidades.'].map((t) => ['pt', add('pt', t)])],
  'engagement-bait': [['pt', add('pt', 'Comente EU QUERO que eu te mando.')], ['pt', add('pt', 'Bom demais. Concorda?')], ['pt', add('pt', 'Marque alguém que precisa ler.')], ['en', add('en', 'Comment “GUIDE” and I’ll send it.')], ['en', add('en', 'Nice. Agree?')], ['en', add('en', 'Tag someone who needs this.')], ...['Thoughts?', 'Agree or disagree?', 'Want the checklist? Comment BOT.', '♻️ Repost to help others.', 'Follow me for more.', 'If you agree, comment yes.'].map((t) => ['en', add('en', t)]), ...['Concorda ou discorda?', 'Quer o checklist? Comenta BOT.', 'Comenta aí o que você acha.', 'Me segue para mais.'].map((t) => ['pt', add('pt', t)])],
  'fake-bold': [['pt', add('pt', 'Isto é 𝗳𝗼𝗿𝘁𝗲.')], ['en', add('en', 'This is 𝘴𝘵𝘳𝘰𝘯𝘨.')]],
  'raw-markdown': [['pt', add('pt', 'Isto é **forte**.')], ['en', add('en', '## Heading')], ['en', add('en', '```\ncode\n```')], ['pt', add('pt', '[texto](alvo)')]],
  'invisible-char': [['pt', add('pt', 'tex\u200Bto')], ['en', add('en', 'te\u200Dxt')], ...['\u3164', '\u2800', '\u180E', '\u034F', '\u2028', '\u061C', '\u115F', '\u17B5', '\uFE00', '\u0007'].map((c) => ['pt', add('pt', `a${c}b`)]), ['en', add('en', 'A l\u0435tter swap.')]],
  link: [['pt', { body: DRAFTS.pt.body.replace('{{LINK}}', '') }], ...['evil.example.com', 'bit.ly/abc', 'evil.xyz/page', 'linktr.ee/x', 'youtu.be/x', 'evil.substack.com', 'evil.tech', 'evil.COM/x', 'evil․com/x'].map((u) => ['en', add('en', `See ${u} for more.`)]), ['en', add('en', 'See {{LINK}}')], ['pt', { linkPlacement: 'comment' }], ['en', add('en', 'Go to https://example.com')], ['pt', add('pt', 'Veja example.com/artigo')]],
  'duplicate-post': [
    ['pt', {}, { ledger: past('pt', { canonical: 'https://blog.example.com/pt/posts/retry-precisa-de-orcamento', angle: 'retry é uma decisão de custo e não de resiliência' }) }],
    ['en', { angle: 'something entirely unrelated' }, { ledger: past('en', { canonical: 'https://blog.example.com/en-US/posts/retries-need-a-budget', text: `${DRAFTS.en.chosenHook}\n\n${DRAFTS.en.body}`.replace('outages', 'failures') }) }],
  ],
  'copied-from-blog': [['pt', add('pt', 'O levantamento foi publicado em 28 de outubro de 2025 e ouviu dez empresas.')], ['en', add('en', 'Every HTTP library offers retries, and almost none asks what they cost the service behind them.')]],
  'hooks-count': [['pt', { hooks: DRAFTS.pt.hooks.slice(0, 2) }], ['en', { hooks: [DRAFTS.en.hooks[0]] }]],
  'hooks-overlap': [['pt', { hooks: [DRAFTS.pt.hooks[0], 'O retry tem custo que quase nunca aparece: multiplica a carga.', DRAFTS.pt.hooks[2]] }], ['en', { hooks: [DRAFTS.en.hooks[0], DRAFTS.en.hooks[0], DRAFTS.en.hooks[2]] }]],
  'hook-first-line': [['pt', { chosenHook: 'Um gancho que não estava na lista.' }], ['en', { body: `${DRAFTS.en.chosenHook}\n\n${DRAFTS.en.body}` }]],
  'dangling-opener': [['pt', { chosenHook: 'Como vimos antes, é por isso que essa abordagem falha.' }], ['pt', { chosenHook: 'Isso derruba o serviço na pior hora.' }], ['en', { chosenHook: 'As we saw in the previous section, retries fail.' }], ['en', { chosenHook: 'They multiply load at the worst moment.' }]],
  'language-mismatch': [['pt', { body: DRAFTS.en.body }], ['en', { body: DRAFTS.pt.body }]],
  'hook-length': [['pt', { chosenHook: `Retry ${'muito '.repeat(30)}caro` }], ['en', { chosenHook: `Retries ${'really '.repeat(30)}cost` }]],
  'length-target': [['pt', { body: 'Curto. {{LINK}}' }], ['en', add('en', 'Some words here. '.repeat(90))]],
  'hashtags-max': [['pt', { hashtags: ['a', 'b', 'c', 'd'] }], ['en', { ...add('en', '#one #two #three'), hashtags: ['four'] }]],
  'opening-question': [['pt', { chosenHook: 'Quanto custa um retry?' }], ['en', { chosenHook: 'What does a retry cost?' }]],
  'generic-opening': [['pt', { chosenHook: 'Feliz em anunciar um artigo sobre retry.' }], ['en', { chosenHook: 'I’m excited to share an article.' }]],
  'ai-voice': [['pt', add('pt', 'Vale ressaltar que essa jornada é um divisor de águas.')], ['en', add('en', 'Let us delve into this game-changer and unlock value.')]],
  specificity: [['pt', { chosenHook: 'Repetir custa.', body: 'É caro e pouca gente mede isso.\n\n{{LINK}}' }], ['en', { chosenHook: 'Retrying costs.', body: 'It is expensive and few people measure it.\n\n{{LINK}}' }]],
  emojis: [['pt', add('pt', '🚀🔥✅💡')], ['en', add('en', '🚀🔥✅💡')]],
  'all-caps': [['pt', add('pt', 'ISTO É UMA LINHA INTEIRA EM CAIXA ALTA')], ['en', add('en', 'THIS IS A WHOLE LINE SHOUTING AT YOU')]],
  'long-paragraph': [['pt', add('pt', filler.repeat(14))], ['en', add('en', 'Some words here. '.repeat(40))]],
  'loose-lines': [['pt', add('pt', 'Uma.\n\nOutra.\n\nMais.\n\nAinda.\n\nOutra vez.\n\nFim.')], ['en', add('en', 'One.\nMore.\nAgain.\nStill.\nYet.\nEnd.')]],
  dash: [['pt', add('pt', 'Retry — sempre ele.')], ['en', add('en', 'Retries – always them.')]],
  attribution: [['pt', { body: 'São 41% das quedas em cascata.\n\nMais um parágrafo sem fonte.\n\n{{LINK}}' }], ['en', { body: 'That is 41% of cascading outages.\n\nOne more paragraph with no source.\n\n{{LINK}}' }]],
  keywords: [['pt', {}, { config: { keywords: ['Kubernetes'] } }], ['en', add('en', 'Idempotent, idempotent, idempotent, idempotent.')], ['pt', { hashtags: ['Kubernetes'] }, { config: { keywords: ['Kubernetes'] } }]],
  'author-line': [['pt', { authorLine: '' }], ['en', { authorLine: 'Not in the post.' }]],
  'alt-text': [['pt', { altText: ' ' }], ['en', { altText: '' }]],
  'preview-tags': [['pt', {}, { source: { ogImage: null } }], ['en', {}, { config: { allowedHosts: ['blog.example.com'] } }]],
  'similar-post': [['pt', {}, { ledger: past('pt', { text: DRAFTS.pt.body.replace('incidentes', 'casos') }) }], ['en', {}, { ledger: past('en', { text: DRAFTS.en.body }) }]],
  'repeated-hook': [['pt', {}, { ledger: past('pt', { hookTemplate: 'custo-escondido' }) }], ['en', {}, { ledger: past('en', { hook: DRAFTS.en.chosenHook.toUpperCase() }) }]],
  cadence: [['pt', {}, { ledger: past('pt', {}, '2026-03-12T02:00:00.000Z') }], ['en', {}, { ledger: past('en', {}, '2026-03-12T02:00:00.000Z') }]],
};

test('toda regra tem severidade, evidência, fonte e casos nos dois idiomas', () => {
  assert.deepEqual(Object.keys(RULES).sort(), Object.keys(FAILS).sort());
  for (const [id, r] of Object.entries(RULES)) {
    assert.ok(['blocker', 'revision', 'warning'].includes(r.severity), id);
    assert.match(r.evidence, /^[OECD]$/, id);
    assert.ok(r.source, id);
    assert.deepEqual([...new Set(FAILS[id].map(([l]) => l))].sort(), ['en', 'pt'], id);
  }
});

test('o draft de referência passa em todas as regras, nos dois idiomas', () => {
  for (const lang of ['pt', 'en']) {
    const r = run(lang);
    assert.deepEqual([r.exit, r.findings], [0, []]);
  }
});

describe('cada regra reprova o que deve, com o exit da severidade', () => {
  for (const [rule, cases] of Object.entries(FAILS)) {
    cases.forEach(([lang, change, env], i) => {
      test(`${rule} (${lang} ${i + 1})`, () => {
        const r = run(lang, change, env);
        assert.ok(rulesOf(r).includes(rule), `achados: ${rulesOf(r)}`);
        const floor = { blocker: 3, revision: 2, warning: 0 }[RULES[rule].severity];
        assert.ok(r.exit >= floor);
        assert.equal(r.findings.find((f) => f.rule === rule).severity, RULES[rule].severity);
      });
    });
  }
});

const clean = (rule, lang, change, env) => assert.ok(!rulesOf(run(lang, change, env)).includes(rule), `${rule}: ${JSON.stringify(run(lang, change, env).findings)}`);

test('termos técnicos legítimos nunca disparam léxicos', () => {
  const technical = 'robust harness ecosystem landscape bot automation scraping robusto ecossistema automação';
  for (const list of Object.keys(LEXICON.pt).filter((k) => k !== 'stopwords')) assert.deepEqual(lexiconHits(list, technical), [], list);
  clean('ai-voice', 'en', add('en', 'A robust harness for the ecosystem: a bot, automation and scraping in this landscape.'));
});

test('regressão: apóstrofo curvo e reto valem igual', () => {
  for (const a of ["'", '’']) {
    assert.ok(rulesOf(run('en', { chosenHook: `I${a}m excited to share this.` })).includes('generic-opening'));
    assert.ok(rulesOf(run('en', add('en', `I${a}ve led this before.`))).includes('invented-experience'));
  }
});

test('regressão: gancho curto seguido de frase longa é aceito', () => {
  const hook = `Retry custa caro. ${'Ele soma carga quando falta folga e '.repeat(5)}pesa.`;
  clean('hook-length', 'pt', { hooks: [hook, ...DRAFTS.pt.hooks.slice(1)], chosenHook: hook });
});

test('regressão: emoji composto com ZWJ não é caractere invisível', () => clean('invisible-char', 'pt', add('pt', 'Time 👩🏽‍💻 e 👨‍👩‍👧 e ❤️‍🔥')));

test('globs, "TODO mundo" e nomes de arquivo não são Markdown, placeholder nem link', () => {
  clean('raw-markdown', 'pt', add('pt', 'A lista **/*.md e src/** pega tudo. C# e #tag.'));
  clean('placeholder', 'pt', add('pt', 'Isso vale para TODO MUNDO.'));
  clean('link', 'en', add('en', 'Node.js, src/index.ts and ASP.NET are fine.'));
});

test('opinião é permitida; experiência com prova literal também', () => {
  clean('invented-experience', 'pt', add('pt', 'Acho que vale medir. Eu trataria como custo.'));
  clean('invented-experience', 'en', add('en', 'I think we need to measure it. We should treat it as cost.'));
  const text = 'Liderei a migração de 12 serviços para filas';
  const change = { ...add('pt', `${text}.`), claims: [{ text, kind: 'author', evidence: { factsFile: 'cv.md', quote: text } }] };
  const r = run('pt', change, { config: { factsFiles: ['cv.md'] } });
  assert.deepEqual(r.findings, []);
});

test('número de factsFile só vale se citado; métrica não confirmada nunca vale', () => {
  const env = { config: { factsFiles: ['cv.md', 'perfil.json'] } };
  assert.ok(rulesOf(run('pt', add('pt', 'São 12 serviços.'), env)).includes('number-without-source'));
  const claim = (text) => ({ ...add('pt', `${text}.`), claims: [{ text, kind: 'author', evidence: { factsFile: 'perfil.json', quote: text } }] });
  assert.equal(run('pt', claim('Reduzi o tempo de build em 35%'), env).exit, 0);
  const denied = rulesOf(run('pt', claim('Reduzi custos de nuvem em 60%'), env));
  for (const rule of ['claim-evidence', 'invented-experience', 'number-without-source']) assert.ok(denied.includes(rule), rule);
});

test('termo vetado sai mascarado em todos os achados', () => {
  const r = run('pt', add('pt', 'Na Empresa Fictícia caiu 42%.'));
  assert.equal(r.exit, 3);
  assert.doesNotMatch(JSON.stringify(r.findings), /empresa fict/i);
  assert.match(r.findings.find((f) => f.rule === 'blocked-term').message, /E\*\*\*/);
  clean('blocked-term', 'pt', add('pt', 'Uma empresa ficticiamente grande.'));
});

test('jobSeekingAllowed libera; procurar outra coisa não é busca de emprego', () => {
  clean('job-seeking', 'pt', add('pt', 'Estou em busca de novas oportunidades.'), { config: { jobSeekingAllowed: true } });
  clean('job-seeking', 'pt', add('pt', 'O time vive em busca de oportunidades de melhoria.'));
  clean('job-seeking', 'en', add('en', 'Teams looking for opportunities to simplify should start here.'));
});

test('citação do artigo entre aspas passa, mesmo longa ou com aspas curvas', () => {
  clean('quote-not-literal', 'pt', add('pt', 'O texto avisa: “a relação é apenas uma correlação”.'));
  clean('copied-from-blog', 'pt', add('pt', 'Diz: "O levantamento foi publicado em 28 de outubro de 2025 e ouviu dez empresas."'));
});

test('link no comentário: corpo sem link, comentário com utm_content=comment', () => {
  const r = run('en', { linkPlacement: 'comment', body: DRAFTS.en.body.replace(': {{LINK}}', '.') });
  assert.equal(r.exit, 0);
  assert.doesNotMatch(r.rendered.post, /https?:/);
  assert.match(r.rendered.comment, /utm_content=comment$/);
});

test('mesmo artigo com outro ângulo e outro texto não é duplicata', () =>
  clean('duplicate-post', 'pt', {}, { ledger: past('pt', { canonical: 'https://blog.example.com/pt/posts/retry-precisa-de-orcamento', angle: 'idempotência em cobrança' }) }));

test('duplicata compara com o texto que o autor publicou de fato, se ele informou', () => {
  const ledger = past('pt', { canonical: 'https://blog.example.com/pt/posts/retry-precisa-de-orcamento', angle: 'idempotência em cobrança' }).replace('"url"', `"final":${JSON.stringify(DRAFTS.pt.body)},"url"`);
  assert.ok(rulesOf(run('pt', {}, { ledger })).includes('duplicate-post'));
});

test('há modelos de gancho para os dois idiomas, com armadilha', () => {
  for (const h of HOOKS) assert.ok(h.pattern.pt && h.pattern.en && h.when && h.trap, h.id);
  assert.equal(new Set(HOOKS.map((h) => h.id)).size, HOOKS.length);
});

test('fontes citadas nas regras e rubrica do revisor existem nas referências', () => {
  const ref = (f) => readFileSync(new URL(`../references/${f}.md`, import.meta.url), 'utf8');
  const algoritmo = ref('algoritmo');
  for (const [id, { source }] of Object.entries(RULES)) assert.ok(['design', 'skills'].includes(source) || algoritmo.includes(`| ${source} |`) || algoritmo.includes(`**${source}**`), `${id}: ${source}`);
  for (const [id, floor] of Object.keys(CRITERIA).map((c) => [c, REVIEW.floors[c] ?? REVIEW.minFloor])) assert.match(ref('revisor'), new RegExp(`\\| \`${id}\` \\|.*\\| ${floor} \\|`), id);
});

const FABRICATED = {
  en: ['We rolled this out last quarter.', 'As a tech lead at a fintech, I rolled this out.', 'I have been a tech lead for years.', 'Our CI caught this last month.', 'The team I lead adopted it.', 'We turned it on in production and regretted it.', 'A client of mine tried this.', 'Speaking as someone who introduced this at two companies.', 'Shipped this last week, no regrets.', 'I think we lost a customer over it.', 'I wrote the policy at my bank.', 'It took us six months to undo it.', 'We "rolled" this out.'],
  pt: ['Coloquei isso em produção ano passado.', 'Ligamos isso em produção.', 'Sou tech lead há anos e vejo isso todo dia.', 'Na empresa onde trabalho, isso é regra.', 'Vi isso acontecer num cliente.', 'A gente ligou isso semana passada.', 'Perdemos um cliente por causa disso.', 'Todo dia aprovo PR de agente.', 'Temos três code owners por pasta.', 'Acho que perdemos duas semanas nisso.', 'Meu chefe pediu isso.', 'Cometi esse erro.'],
};
const HONEST = {
  en: ['I think the list matters more.', 'I would start with docs.', 'I’d need better data.', 'We should treat this as policy.', 'I used to think review was about bugs.', 'We used to call this rubber-stamping.', 'I tried to find a study on this and found none.', 'I link the sources in my article.', 'My take: start small.', 'US companies answered most of it.', 'The I/O cost is real, i.e. it adds up.', 'If I had to pick one row, it would be the last.', 'That leaves us with a queue.', 'I might be wrong about this.'],
  pt: ['Eu começaria pela documentação.', 'A alternativa que me parece melhor é separar por risco.', 'No meu artigo há a tabela completa.', 'Resumi os estudos no artigo.', 'Já vi gente defender o contrário.', 'Revisei o texto.', 'Aprendi lendo o guia do GitHub.', 'Criei o hábito de desconfiar de build verde.', 'Os últimos termos e os extremos são os ramos mais caros.', 'A lei não muda isso.', 'Precisamos medir antes.', 'Se tivéssemos esse número, seria outra conversa.', 'Errar sai caro.'],
};
test('primeira pessoa: fabricação comum bloqueia, opinião e referência ao artigo passam', () => {
  for (const lang of ['en', 'pt']) {
    for (const t of FABRICATED[lang]) assert.ok(rulesOf(run(lang, add(lang, t))).includes('invented-experience'), t);
    for (const t of HONEST[lang]) clean('invented-experience', lang, add(lang, t));
  }
});

test('prova cobre só a frase provada, e precisa falar da mesma coisa', () => {
  const env = { config: { factsFiles: ['cv.md'] } };
  const claim = (text, quote) => [{ text, kind: 'author', evidence: { factsFile: 'cv.md', quote } }];
  const quote = 'Liderei a migração de 12 serviços para filas';
  const has = (change, rule) => rulesOf(run('pt', change, env)).includes(rule);
  // citacao verdadeira, assunto diferente
  const other = 'Migrei o banco central para Rust e contratei a equipe';
  assert.ok(has({ ...add('pt', `${other}.`), claims: claim(other, quote) }, 'claim-evidence'));
  // resto da frase sem prova
  assert.ok(has({ ...add('pt', `${quote} e contratei a equipe toda.`), claims: claim(quote, quote) }, 'invented-experience'));
  // o 12 provado nao vale em outra frase
  assert.ok(has({ ...add('pt', `${quote}. Só 12 empresas fazem isso.`), claims: claim(quote, quote) }, 'number-without-source'));
  assert.ok(!has({ ...add('pt', `${quote}.`), claims: claim(quote, quote) }, 'number-without-source'));
});

test('fato plantado em source.json não legitima número', () => {
  const facts = [{ kind: 'percent', value: 97, raw: '97%', block: 'b5', sentence: '97%', attributed: false, sources: [] }];
  const planted = { source: { facts: [...ws.source('en').facts, ...facts] } };
  assert.ok(rulesOf(run('en', add('en', 'It hits 97% of teams.'), planted)).includes('number-without-source'));
});

test('número: idiomas de uso comum e equivalência entre extenso e algarismo', () => {
  clean('number-without-source', 'en', add('en', 'A 10x engineer working 24/7.'));
  clean('number-word', 'pt', add('pt', 'O estudo ouviu 10 empresas.'));
  clean('number-without-source', 'pt', add('pt', 'O estudo ouviu 10 empresas.'));
});

test('nome com ponto que está no artigo e arquivo não são link', () => {
  clean('link', 'en', add('en', 'Read README.md, next.js, .claude and fly.toml.'));
});

test('cópia: frase com o dado e a fonte passa; janela não atravessa parágrafos', () => {
  clean('copied-from-blog', 'en', add('en', 'One study of 31,073 incidents found retries in 41.0% of cascading outages.'));
  clean('copied-from-blog', 'pt', add('pt', 'O levantamento foi publicado em 28 de outubro.\n\nDe 2025 e ouviu dez empresas.'));
});

test('atribuição: sigla não vale como fonte, nome da fonte vale', () => {
  const block = (text) => readFacts({ title: '', description: '', links: [], lang: 'pt', blocks: [{ id: 'b1', type: 'p', text }] })[0];
  assert.equal(block('Nos PRs de IA, 59% passam no CI.').attributed, false);
  // o dado herda a fonte citada antes no mesmo paragrafo
  assert.deepEqual(block('A pesquisa da Acme saiu ontem. Nela, 59% concordam.').sources, ['Acme']);
  const body = (s) => ({ body: `${s}\n\n{{LINK}}` });
  assert.ok(rulesOf(run('en', body('For AI and CI, 41.0% of outages have it.'))).includes('attribution'));
  assert.ok(run('pt', body('São 41% das quedas em cascata.')).findings.some((f) => f.rule === 'attribution' && /estudo com 31\.073/.test(f.message)));
});

test('abertura com "these days" ou "this year" não é referência solta', () => {
  for (const chosenHook of ['These days every service retries.', 'This year retries got cheaper to write.']) clean('dangling-opener', 'en', { chosenHook });
});

test('falsos positivos de isca e busca de emprego', () => {
  clean('engagement-bait', 'en', add('en', 'Type checks catch more than tired eyes, in the comments on a diff or elsewhere.'));
  clean('job-seeking', 'en', add('en', 'A bot seeking a new position in the queue.'));
});

// amostras novas, por regra: [idioma, frase, deve ser pega]
const SAMPLES = {
  'invented-experience': [
    ['pt', 'Lembro de quando o time perdeu uma semana com isso.', true], ['pt', 'Quando cuidava da infra de uma fintech, bot não aprovava nada.', true], ['pt', 'Já tinha colocado no ar antes do aviso.', true],
    ['pt', 'Teríamos subido o bug sem o dono do código.', true], ['pt', 'O que achamos depois de ligar surpreendeu a empresa.', true], ['pt', 'Mantenho três pipelines assim.', true],
    ['en', 'I’d already deployed it before the docs warned anyone.', true], ['en', 'We would have shipped the bug.', true],
    ['pt', 'Migrei the whole pipeline to the cloud and it was the best call of the year.', true],
    ['en', 'To me the survey is weak evidence.', false], ['en', 'Honestly, I expected a lower rate.', false], ['en', 'Let me be blunt: a list is a decision.', false], ['en', 'I keep wondering who answers for it.', false],
    ['en', 'Call me conservative, but a budget is cheap.', false], ['en', 'Nobody asked me, but the budget matters.', false], ['en', 'I would have liked a larger sample.', false], ['en', 'I’d never let a retry touch billing.', false],
    ['en', 'Deploys to us-east-1 follow the same rule.', false], ['en', 'A Type I error is a retry that should not happen.', false], ['en', 'For i in the list of calls, check the owner.', false],
    ['pt', 'Se eu tivesse que escolher um controle, seria o orçamento.', false], ['pt', 'Não vejo um padrão seguro aqui.', false], ['pt', 'Convenhamos: build verde não é revisão.', false], ['pt', 'Pode me chamar de conservador.', false],
    ['pt', 'Quem usa Vim ou VS Code revisa igual.', false], ['pt', 'O capítulo VI do guia fala de testes.', false], ['pt', 'Uso de retry cresceu.', false], ['pt', 'Teríamos outro cenário com orçamento.', false], ['pt', 'Quando faltava orçamento, a fila crescia.', false],
  ],
  'engagement-bait': [
    ['en', 'Follow for more posts like this.', true], ['en', 'Repost so your team sees it.', true], ['en', 'Reply "list" and get it.', true], ['en', 'What do you think?', true], ['en', 'Save for later.', true], ['en', 'Tag your manager.', true],
    ['pt', 'Segue para mais posts assim.', true], ['pt', 'Marca o colega que cuida do CI.', true], ['pt', 'O que você acha?', true], ['pt', 'Deixe sua opinião nos comentários.', true], ['pt', 'Manda pro seu tech lead.', true],
    ['en', 'Follow the critical path from input to output.', false], ['en', 'Save the trial log.', false], ['en', 'Reply to the bot as you would to a person.', false], ['en', 'Repost-style changelogs do not help.', false], ['en', 'Share the plan with the code owner.', false],
    ['pt', 'Siga um caminho crítico.', false], ['pt', 'Marque a versão só depois do CI.', false], ['pt', 'Salve o registro do teste.', false], ['pt', 'Envie o diff de volta para o autor.', false], ['pt', 'Deixe o comentário onde o código está.', false],
  ],
  'job-seeking': [
    ['en', 'Seeking a staff engineer position.', true], ['en', 'Actively looking.', true], ['en', 'Available immediately.', true], ['en', 'Freelance slots open from January.', true], ['en', 'If your team is hiring seniors, reach out.', true],
    ['pt', 'Busco posição de staff engineer.', true], ['pt', 'Disponível de imediato.', true], ['pt', 'Considerando novas posições.', true], ['pt', 'Quero mudar de empresa.', true], ['pt', 'Aceito convites para entrevistas.', true],
    ['en', 'The bot is not looking for a job; it wants a rule.', false], ['en', 'Available evidence is thin.', false], ['en', 'Teams hiring juniors should protect time.', false], ['en', 'Seeking consensus slows the merge.', false],
    ['pt', 'Quero um contrato claro entre serviços.', false], ['pt', 'Aberto a interpretação, esse padrão.', false], ['pt', 'Procurando a causa do bug, o time achou outra.', false], ['pt', 'Disponível no plano Enterprise.', false],
  ],
  'vague-quantity': [
    ['en', 'A third of all merges skip it.', true], ['en', 'Time fell by two-thirds.', true], ['en', 'Adoption grew fivefold.', true], ['en', 'Incidents quintupled.', true], ['en', 'Nine out of ten engineers agree.', true], ['en', 'Most teams skip it.', true],
    ['pt', 'Um terço dos merges passa.', true], ['pt', 'Um quarto dos PRs quebra.', true], ['pt', 'O uso quintuplicou.', true], ['pt', 'Quase uma centena de times testou.', true],
    ['en', 'The trial lasts a quarter.', false], ['en', 'Use a scaffold.', false], ['pt', 'O código duplicado fica.', false],
  ],
  'number-without-source': [
    ['en', 'Node 22 or Python 3 does not matter here.', false], ['en', 'ISO 27001 auditors will ask.', false], ['pt', 'Node 22 ou Python 3, tanto faz.', false], ['pt', 'Quase ninguém lê diff de mil linhas.', false], ['en', 'It is a 50/50 call.', false],
    ['en', 'In Brazil 40 teams tried it.', true], ['en', 'Python 73% faster.', true], ['en', 'About 73 of them.', true],
  ],
  link: [
    ['en', 'See example。com for more.', true], ['en', 'More at example[dot]com.', true], ['en', 'More at hxxps://example.com.', true], ['en', 'See Example.com now.', true],
    ['en', 'Edit main.tf, schema.prisma, app.vue and .env.example.', false], ['en', 'Socket.io and Deno.land users, same rule.', false],
  ],
  'invisible-char': [['en', 'a\uFE0Fb', true], ['en', 'a\u{E0100}b', true], ['en', 'a\uFFFCb', true], ['en', 'Keycap 1\uFE0F\u20E3 and heart \u2764\uFE0F stay.', false]],
  'blocked-term': [['pt', 'Na Empresa/Fictícia.', true], ['pt', 'Na Empresa Fictícia™.', true], ['pt', 'Na Empr3sa Fictíc1a.', true], ['pt', 'Uma empresa qualquer.', false]],
};
test('amostras da segunda revisão: pega o que deve e não barra opinião nem nome técnico', () => {
  for (const [rule, list] of Object.entries(SAMPLES)) for (const [lang, text, caught] of list) assert.equal(rulesOf(run(lang, add(lang, text))).includes(rule), caught, `${rule}: ${text}`);
});

test('gancho com determinante e substantivo passa; pronome solto, não', () => {
  for (const [lang, chosenHook, caught] of [
    ['en', 'This default looks harmless until it counts everywhere.', false], ['en', 'However you configure it, a blank list is a decision.', false], ['en', 'So far, nobody measured it.', false], ['pt', 'Esse padrão parece seguro até a fila crescer.', false],
    ['en', 'This is why retries fail.', true], ['en', 'However, retries fail.', true], ['pt', 'Esse é o problema do retry.', true], ['pt', 'Isso falha na pior hora.', true],
  ]) assert.equal(rulesOf(run(lang, { chosenHook })).includes('dangling-opener'), caught, chosenHook);
});

test('hashtag com nome técnico numerado passa; com dado, não', () => {
  clean('number-without-source', 'en', { hashtags: ['web3'] });
  for (const tag of ['top10', '73percent', 'Top100Devs']) assert.ok(rulesOf(run('en', { hashtags: [tag] })).includes('number-without-source'), tag);
});

test('cópia do blog aponta todas as frases copiadas de uma vez', () => {
  const r = run('en', add('en', 'Every HTTP library offers retries, and almost none asks what they cost the service behind them. Example Labs reports an average cost of $3.5 million per year, noting that the relationship is only a correlation.'));
  assert.equal(r.findings.filter((f) => f.rule === 'copied-from-blog').length, 2);
});
