import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseNumbers, sameNumber } from '../scripts/lib/numbers.mjs';

const one = (text, lang) => { const r = parseNumbers(text, lang); assert.equal(r.length, 1, `${text}: ${JSON.stringify(r)}`); return r[0]; };
const same = (a, la, b, lb) => sameNumber(one(a, la), one(b, lb));

test('formatos PT e EN equivalentes', () => {
  assert.ok(same('31,073 comments', 'en', '31.073 comentários', 'pt'));
  assert.ok(same('41.0%', 'en', '41,0%', 'pt'));
  assert.ok(same('41 percent', 'en', '41 por cento', 'pt'));
  assert.ok(same('$3.5M', 'en', 'US$ 3,5 milhões', 'pt'));
  assert.ok(same('October 28, 2026', 'en', '28 de outubro de 2026', 'pt'));
  assert.ok(same('1,234.56', 'en', '1.234,56', 'pt'));
  assert.ok(same('3x', 'en', '3 vezes', 'pt'));
  assert.ok(same('10k', 'en', '10 mil', 'pt'));
});

test('mesmo valor com outra unidade não sustenta', () => {
  assert.ok(!same('40%', 'pt', '40 pessoas', 'pt'));
  assert.ok(!same('5%', 'pt', '5 pontos percentuais', 'pt'));
  assert.ok(!same('R$ 40', 'pt', 'US$ 40', 'pt'));
  assert.ok(!same('3x', 'en', '3 teams', 'en'));
  assert.ok(!same('1.234', 'en', '1,234', 'en'));
});

test('data menos precisa que a fonte vale; mais precisa ou diferente, não', () => {
  assert.ok(same('outubro de 2026', 'pt', '28 de outubro de 2026', 'pt'));
  assert.ok(same('2026', 'pt', '28/10/2026', 'pt'));
  assert.ok(!same('28 de outubro de 2026', 'pt', 'outubro de 2026', 'pt'));
  assert.ok(!same('27 de outubro', 'pt', '28 de outubro de 2026', 'pt'));
});

test('nomes técnicos, URL e marcador de lista não são dados', () => {
  for (const t of ['S3 e OAuth2', 'GPT-5 com 2FA', '#100DaysOfCode', 'veja https://example.com/2026/99', '1. primeiro\n2) segundo', '1\uFE0F\u20E3 passo']) assert.deepEqual(parseNumbers(t, 'pt'), [], t);
});

test('faixa percentual, "times" em português e número por extenso', () => {
  assert.deepEqual(parseNumbers('40-60%', 'en').map((n) => n.kind), ['percent', 'percent']);
  assert.equal(one('5 times usam', 'pt').kind, 'count');
  assert.deepEqual([one('dez engenheiros', 'pt').value, one('nine-engineer team', 'en').value], [10, 9]);
  assert.deepEqual(parseNumbers('os dois de sempre, one of them', 'pt'), []);
});
