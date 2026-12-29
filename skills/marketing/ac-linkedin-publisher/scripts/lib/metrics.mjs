// Leitura do ledger: relatorio de variantes e tabela de runs.
import { existsSync } from 'node:fs';
import { publishedPosts } from './state.mjs';

const MIN_POSTS = 10;
const MIN_GROUP = 5;
const MIN_EFFECT = 0.15;

const median = (list) => {
  const s = [...list].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length ? (s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2) : null;
};

/** Compara link no corpo e no comentario por sessoes no blog. Amostra pequena nao gera conclusao. */
export function report(ledger) {
  const posts = publishedPosts(ledger).filter((p) => Number.isFinite(p.metrics?.sessions));
  const variants = Object.fromEntries(
    ['body', 'comment'].map((v) => {
      const group = posts.filter((p) => p.linkPlacement === v);
      return [v, { n: group.length, medianSessions: median(group.map((p) => p.metrics.sessions)) }];
    }),
  );
  const { body, comment } = variants;
  let conclusion = null;
  let note;
  if (posts.length < MIN_POSTS) note = `sem conclusão: ${posts.length} posts com sessões registradas (mínimo ${MIN_POSTS})`;
  else if (Math.min(body.n, comment.n) < MIN_GROUP) note = `sem conclusão: cada variante precisa de ${MIN_GROUP} posts (body n=${body.n}, comment n=${comment.n})`;
  else {
    const [hi, lo] = [Math.max(body.medianSessions, comment.medianSessions), Math.min(body.medianSessions, comment.medianSessions)];
    if (hi === 0 || (hi - lo) / hi < MIN_EFFECT) note = `sem diferença relevante (menos de ${MIN_EFFECT * 100}%)`;
    else {
      conclusion = body.medianSessions > comment.medianSessions ? 'body' : 'comment';
      note = `"${conclusion}" trouxe mais sessões na mediana. É correlação em amostra pequena, não prova`;
    }
  }
  return { posts: posts.length, variants, conclusion, note };
}

/** Situacao do run e o proximo comando. `check` roda lint + revisao no texto atual. */
export function runStatus(run, ledger, check) {
  const last = ledger.filter((p) => p.run === run.name).at(-1);
  const step = (state, command) => ({ run: run.name, state, next: command ? `${command} ${run.name}` : '' });
  if (last?.publishedAt) return last.metrics ? step('publicado e medido', '') : step('publicado', 'metrics');
  if (!existsSync(run.file('draft.json'))) return step('extraído', 'brief');
  const { hash, lintExit, reviewExit } = check(run);
  if (last && last.hash === hash) return step('pacote pronto', 'published');
  if (!run.read('draft.json').body) return step('escreva o draft.json', 'lint');
  if (lintExit) return step(lintExit === 3 ? 'bloqueado no lint' : 'lint pede revisão', 'lint');
  if (reviewExit === 3) return step('revisão esgotada: decisão do usuário', '');
  if (reviewExit) {
    const review = run.read('review.json');
    return review?.hash === hash ? step('revisão pendente ou reprovada', 'review-check') : step('falta revisão isolada', 'review-pack');
  }
  return run.read('approval.json')?.hash === hash ? step('aprovado', 'package') : step('falta aprovação do usuário', 'preview');
}
