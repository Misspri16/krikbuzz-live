import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreboard } from './scoring.js';

const ball = (o = {}) => ({ runs: 0, extra_runs: 0, is_wicket: false, legal: true, ...o });

test('wides do not count as legal balls', () => {
  const s = scoreboard([ball({ runs: 4 }), ball({ extra_runs: 1, legal: false })]);
  assert.equal(s.runs, 5);
  assert.equal(s.overs, '0.1');
});
test('six legal balls make one over', () => {
  const s = scoreboard(Array.from({ length: 6 }, () => ball({ runs: 1 })));
  assert.equal(s.overs, '1.0');
  assert.equal(s.runRate, 6);
});
test('wickets are counted', () => {
  assert.equal(scoreboard([ball({ is_wicket: true }), ball()]).wickets, 1);
});
test('empty innings', () => {
  assert.deepEqual(scoreboard([]), { runs: 0, wickets: 0, overs: '0.0', legalBalls: 0, runRate: 0 });
});
