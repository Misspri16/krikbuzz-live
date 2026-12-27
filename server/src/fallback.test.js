import test from 'node:test';
import assert from 'node:assert/strict';
import { fallbackAnswer } from './fallback.js';

const facts = {
  innings_totals: [{ innings: 3, runs: 41, wickets: 2, legal_balls: 26 }],
  batters: [{ batter: 'Kohli', runs: 30 }],
  bowlers: [{ bowler: 'Starc', wickets: 2 }],
};
test('top scorer', () => assert.match(fallbackAnswer('Who is the top scorer?', facts), /Kohli.*30/));
test('most wickets', () => assert.match(fallbackAnswer('Who has taken the most wickets?', facts), /Starc.*2/));
test('wickets fallen', () => assert.equal(fallbackAnswer('How many wickets have fallen?', facts), '2 wickets have fallen this innings.'));
test('score', () => assert.equal(fallbackAnswer('What is the score?', facts), 'The score is 41/2 after 4.2 overs.'));
test('unknown question returns null', () => assert.equal(fallbackAnswer('What is the capital of France?', facts), null));
