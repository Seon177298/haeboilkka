import test from 'node:test';
import assert from 'node:assert/strict';
import { sunEvents, sunPosition, kstMidnight } from '../js/sun.js';
const mins = (ms, d) => (ms - kstMidnight(d)) / 60000;
// 2027-01-01 일출: 공개된 명소별 시각표와 1분 이내로 맞아야 한다.
for (const [n, la, lo, h, m] of [
  ['간절곶', 35.3592, 129.3618, 7, 31],
  ['호미곶', 36.076, 129.566, 7, 32],
  ['정동진', 37.6977, 129.0254, 7, 39],
  ['서울', 37.5665, 126.978, 7, 47],
])
  test(`${n} 일출 ${h}:${m}`, () => {
    const r = mins(sunEvents('2027-01-01', la, lo).rise, '2027-01-01');
    assert.ok(Math.abs(r - (h * 60 + m)) <= 1.2, `계산값 ${(r / 60) | 0}:${(r % 60).toFixed(1)}`);
  });
test('춘분 무렵 해는 거의 정동에서 뜬다', () => {
  const e = sunEvents('2027-03-21', 37.5, 127);
  assert.ok(Math.abs(sunPosition(e.rise, 37.5, 127).az - 90) < 1.2);
});
test('산이 높으면 일출이 늦어진다', () => {
  const a = sunEvents('2027-01-01', 37.5, 127).rise;
  const b = sunEvents('2027-01-01', 37.5, 127, () => 5).rise;
  assert.ok(b - a > 25 * 60e3 && b - a < 50 * 60e3);
});
