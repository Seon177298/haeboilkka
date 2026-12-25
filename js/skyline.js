// 건물 윤곽 자료를 장면용 배열로 푼다. 칸마다 [가까운 건물 높이각, 거리, 먼 건물 높이각, 거리]
export const SKY_N = 3600;
export function unpackSkyline(o) {
  const a = new Float32Array(SKY_N * 8).fill(-99);
  [o?.near, o?.far].forEach((l, b) => {
    for (let i = 0; i < (l?.length ?? 0); i += 4)
      for (let k = l[i]; k < l[i] + l[i + 1]; k++) { a[k * 4 + b * 2] = l[i + 2] / 100; a[k * 4 + b * 2 + 1] = l[i + 3] * 10; }
  });
  const b = o?.bridge ?? []; // 둘째 줄: 다리 상판 위·아래, 케이블
  for (let i = 0; i < b.length; i += 4) for (let k = 0; k < 3; k++) a[(SKY_N + b[i]) * 4 + k] = b[i + 1 + k] / 100;
  return a;
}
