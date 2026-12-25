import test from 'node:test';
import assert from 'node:assert/strict';
import { judge, transmit, score, reach, MEMBERS } from '../js/forecast.js';
const loc = (f) => ({ time: [0, 10800e3, 21600e3], low: Array.from({ length: MEMBERS }, (_, m) => Array(3).fill(f(m))), mid: Array(MEMBERS).fill([0, 0, 0]), high: Array(MEMBERS).fill([0, 0, 0]), rain: Array(MEMBERS).fill([0, 0, 0]) });
test('맑으면 51개 모두 또렷, 완전히 흐리면 모두 안 보임', () => {
  const a = judge(loc(() => 0), loc(() => 0), 5e6), b = judge(loc(() => 100), loc(() => 0), 5e6);
  assert.deepEqual([a.clear, a.part, a.hidden], [51, 0, 0]);
  assert.deepEqual([b.clear, b.part, b.hidden], [0, 0, 51]);
  assert.equal(score(a), 1); assert.equal(score(b), 0);
});
test('예보마다 다르면 나눠서 센다', () => {
  const a = judge(loc((m) => (m < 20 ? 0 : 100)), loc(() => 0), 5e6);
  assert.equal(a.clear, 20); assert.equal(a.hidden, 31);
});
test('구름이 많을수록 덜 보이고 비가 오면 더 줄어든다', () => {
  assert.ok(transmit(10, 0, 0, 0) > transmit(40, 0, 0, 0));
  assert.ok(transmit(10, 0, 0, 1) < transmit(10, 0, 0, 0));
});
test('예보 범위 밖이면 숫자를 만들지 않는다', () => assert.equal(judge(loc(() => 0), loc(() => 0), 9e9), null));
test('낮은 시선일수록 먼 곳의 구름에 닿는다', () => {
  assert.ok(reach(1, 1200, 5) > reach(5, 1200, 5));
  assert.ok(Math.abs(reach(45, 1200, 0) - 1200) < 5);
});
