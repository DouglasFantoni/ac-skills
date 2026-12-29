import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, test } from 'node:test';
import { HOOKS, LEXICON, REVIEW, RULES, lexiconHits } from '../scripts/lib/data.mjs';
import { buildConfig, openRun } from '../scripts/lib/state.mjs';
import { lint } from '../scripts/lib/lint.mjs';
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
  'draft-shape': [['pt', { claims: null }], ['en', { lang: 'pt' }], ['pt', { hashtags: ['duas palavras'] }]],
  'length-max': [['pt', add('pt', filler.repeat(70))], ['en', add('en', 'Some words here. '.repeat(200))]],
  placeholder: [['pt', add('pt', 'São {{seu número}} casos.')], ['en', add('en', '[MY TAKE] goes here')], ['pt', add('pt', 'TODO: revisar')], ['en', add('en', 'TODO check this')], ['pt', add('pt', '{número com fonte} aqui')]],
  'model-residue': [['pt', add('pt', 'Como uma IA, não opino.')], ['en', add('en', 'As an AI, I cannot say. oaicite')], ['en', add('en', 'See turn0search0 for it')]],
  'number-without-source': [['pt', add('pt', 'Caiu 42% no período.')], ['en', add('en', 'It fell 42% overall.')], ['pt', add('pt', 'Foram 41 quedas.')], ['en', add('en', 'It cost $31,073 total.')], ['pt', add('pt', 'Desde 5 de maio de 2020.')], ['pt', add('pt', 'O config tinha 77 tentativas.')]],
  'number-word': [['pt', add('pt', 'São sete empresas nisso.')], ['en', add('en', 'It took seven companies.')]],
  'quote-not-literal': [['pt', add('pt', 'O texto diz “retry sempre derruba tudo”.')], ['en', add('en', 'It says "retries always kill services".')]],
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
  'blocked-term': [['pt', add('pt', 'Aconteceu na EMPRESA FICTICIA.')], ['en', add('en', 'It happened at empresa-fictícia.')], ['pt', { hashtags: ['EmpresaFicticia'] }], ['pt', { altText: 'Logo da Empresa Fictícia' }]],
  'job-seeking': [['pt', add('pt', 'Estou em busca de novas oportunidades.')], ['en', add('en', 'I’m looking for a new role.')], ['pt', { hashtags: ['OpenToWork'] }]],
  'engagement-bait': [['pt', add('pt', 'Comente EU QUERO que eu te mando.')], ['pt', add('pt', 'Bom demais. Concorda?')], ['pt', add('pt', 'Marque alguém que precisa ler.')], ['en', add('en', 'Comment “GUIDE” and I’ll send it.')], ['en', add('en', 'Nice. Agree?')], ['en', add('en', 'Tag someone who needs this.')]],
  'fake-bold': [['pt', add('pt', 'Isto é 𝗳𝗼𝗿𝘁𝗲.')], ['en', add('en', 'This is 𝘴𝘵𝘳𝘰𝘯𝘨.')]],
  'raw-markdown': [['pt', add('pt', 'Isto é **forte**.')], ['en', add('en', '## Heading')], ['en', add('en', '```\ncode\n```')], ['pt', add('pt', '[texto](alvo)')]],
  'invisible-char': [['pt', add('pt', 'tex\u200Bto')], ['en', add('en', 'te\u200Dxt')]],
  link: [['pt', { body: DRAFTS.pt.body.replace('{{LINK}}', '') }], ['en', add('en', 'See {{LINK}}')], ['pt', { linkPlacement: 'comment' }], ['en', add('en', 'Go to https://example.com')], ['pt', add('pt', 'Veja example.com/artigo')]],
  'duplicate-post': [
    ['pt', {}, { ledger: past('pt', { canonical: 'https://blog.example.com/pt/posts/retry-precisa-de-orcamento', angle: 'retry é uma decisão de custo e não de resiliência' }) }],
    ['en', { angle: 'something entirely unrelated' }, { ledger: past('en', { canonical: 'https://blog.example.com/en-US/posts/retries-need-a-budget', text: `${DRAFTS.en.chosenHook}\n\n${DRAFTS.en.body}`.replace('outages', 'failures') }) }],
  ],
  'copied-from-blog': [['pt', add('pt', 'Toda biblioteca de HTTP oferece retry, e quase nenhuma pergunta quanto ele custa.')], ['en', add('en', 'Every HTTP library offers retries, and almost none asks what they cost.')]],
  'hooks-count': [['pt', { hooks: DRAFTS.pt.hooks.slice(0, 2) }], ['en', { hooks: [DRAFTS.en.hooks[0]] }]],
  'hooks-overlap': [['pt', { hooks: [DRAFTS.pt.hooks[0], 'O retry tem custo que quase nunca aparece: multiplica a carga.', DRAFTS.pt.hooks[2]] }], ['en', { hooks: [DRAFTS.en.hooks[0], DRAFTS.en.hooks[0], DRAFTS.en.hooks[2]] }]],
  'hook-first-line': [['pt', { chosenHook: 'Um gancho que não estava na lista.' }], ['en', { body: `${DRAFTS.en.chosenHook}\n\n${DRAFTS.en.body}` }]],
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
  keywords: [['pt', {}, { config: { keywords: ['Kubernetes'] } }], ['en', add('en', 'Idempotent, idempotent, idempotent, idempotent.')]],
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
  clean('copied-from-blog', 'pt', add('pt', 'Diz: "Toda biblioteca de HTTP oferece retry, e quase nenhuma pergunta quanto ele custa."'));
});

test('link no comentário: corpo sem link, comentário com utm_content=comment', () => {
  const r = run('en', { linkPlacement: 'comment', body: DRAFTS.en.body.replace(': {{LINK}}', '.') });
  assert.equal(r.exit, 0);
  assert.doesNotMatch(r.rendered.post, /https?:/);
  assert.match(r.rendered.comment, /utm_content=comment$/);
});

test('mesmo artigo com outro ângulo e outro texto não é duplicata', () =>
  clean('duplicate-post', 'pt', {}, { ledger: past('pt', { canonical: 'https://blog.example.com/pt/posts/retry-precisa-de-orcamento', angle: 'idempotência em cobrança' }) }));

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
