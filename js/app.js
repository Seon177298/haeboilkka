import { Scene } from './scene.js';
import { unpackHorizon, buildHorizon, Dem, TILE_URL, skyline } from './horizon.js';
import { apparentSun, sunEvents, hhmm, kstDate, kstMidnight } from './sun.js';
import { score, sightPoints, judge, judgeTime, parseEnsemble, ensembleUrl, groundUrl, groundAt } from './forecast.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const json = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); };
const NEW_YEAR = '2027-01-01';
const LABEL = { rise: '해돋이', set: '노을' };
const OUT = ['또렷이 보임', '구름 사이', '안 보임'];
const S = { tab: 'rise', date: null, id: null, custom: null, outcome: 0, t: 0, near: null, playing: false, real: false };
let spots, fc, scene, photos = {}, cur = null;
const horizons = new Map();

const dayName = (d) => {
  const n = Math.round((kstMidnight(d) - kstMidnight(kstDate(Date.now()))) / 864e5);
  return n === 0 ? '오늘' : n === 1 ? '내일' : `${+d.slice(5, 7)}월 ${+d.slice(8)}일`;
};
const lead = (d) => Math.round((kstMidnight(d) - kstMidnight(kstDate(Date.now()))) / 864e5);
const find = (id) => (id === 'me' ? S.custom : spots.find((s) => s.id === id));
async function horizonOf(s) {
  if (s.horizon) return s.horizon;
  if (!horizons.has(s.id)) horizons.set(s.id, json(`data/h/${s.id}.json`).then(unpackHorizon).catch((e) => { horizons.delete(s.id); throw e; }));
  return horizons.get(s.id);
}
const towns = new Map();
function townOf(s) {
  if (s.horizon) return null;
  if (!towns.has(s.id)) towns.set(s.id, json(`data/s/${s.id}.json`).catch(() => null));
  return towns.get(s.id);
}
// 한 명소의 그날 예보. v=[또렷, 구름 사이, 안 보임]
function entry(s, kind = S.tab, date = S.date) {
  if (s.fc) return s.fc[kind]?.[date] ?? null;
  const i = fc.dates.indexOf(date);
  return i < 0 ? null : fc.spots[s.id]?.[kind]?.[i] ?? null;
}
const pts = (e) => (e?.v ? score({ clear: e.v[0], part: e.v[1], n: e.v[0] + e.v[1] + e.v[2] }) : -1);
const verdict = (e) => {
  if (!e?.v) return '이 날짜는 예보가 아직 없습니다';
  const p = pts(e);
  return p >= 0.7 ? '볼 가능성이 높습니다' : p >= 0.45 ? '구름에 따라 갈립니다' : p >= 0.2 ? '보기 어려울 수 있습니다' : '기대하기 어렵습니다';
};
const km = (a, b) => { const r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r; return Math.hypot(x, y) * 6371; };

function pool() {
  const l = spots.filter((s) => s.for.includes(S.tab));
  l.sort((a, b) => (S.near ? km(S.near, a) - km(S.near, b) : pts(entry(b)) - pts(entry(a))));
  return S.custom ? [S.custom, ...l] : l;
}

/* ---------- 목록 ---------- */
const HOLIDAY = new Set(['2026-12-25', '2027-01-01']);
const dow = (d) => new Date(d + 'T12:00:00Z').getUTCDay();
const tone = (d) => (HOLIDAY.has(d) || dow(d) === 0 ? 'sun' : dow(d) === 6 ? 'sat' : '');
function renderDates() {
  $('dates').replaceChildren(...fc.dates.filter((d) => lead(d) >= 0).map((d) => {
    const b = el('button', tone(d));
    b.append(el('small', '', lead(d) === 0 ? '오늘' : '일월화수목금토'[dow(d)]), String(+d.slice(8)));
    b.setAttribute('aria-pressed', d === S.date);
    b.setAttribute('aria-label', `${+d.slice(5, 7)}월 ${+d.slice(8)}일`);
    b.onclick = () => { S.date = d; S.outcome = null; update(true); };
    return b;
  }));
  const on = $('dates').querySelector('[aria-pressed=true]');
  if (on) $('dates').scrollLeft = on.offsetLeft - ($('dates').clientWidth - on.offsetWidth) / 2;
}
function renderList() {
  $('lh').textContent = S.near ? '가까운 곳부터' : '잘 보일 곳부터';
  $('hs').textContent = S.tab === 'rise' ? '해 뜸' : '해 짐';
  $('rows').replaceChildren(...pool().map((s) => {
    const e = entry(s), tr = el('tr'), b = el('button', '', s.name);
    b.append(el('small', '', s.area + (S.near ? `, ${Math.round(km(S.near, s))}km` : '')));
    const go = () => { S.id = s.id; S.outcome = null; update(true); if (innerWidth < 900) $('stage').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); };
    tr.onclick = go;
    tr.setAttribute('aria-current', s.id === S.id);
    const a = el('td'), n = el('td', 'n');
    a.append(b);
    if (e?.v) {
      const all = e.v[0] + e.v[1] + e.v[2], bar = el('span', 'bar');
      for (const k of [0, 1]) { const i = el('i'); i.style.width = `${(e.v[k] / all) * 100}%`; bar.append(i); }
      n.append(el('b', '', e.v[0]), `/${all}`, bar);
    } else n.textContent = '없음';
    tr.append(a, el('td', '', e ? hhmm(e.t * 6e4) : ''), el('td', 'tp', e?.feels != null ? `${e.feels}도` : ''), n);
    return tr;
  }));
}
function renderAnswer() {
  const best = spots.filter((s) => s.for.includes(S.tab)).sort((x, y) => pts(entry(y)) - pts(entry(x)))[0];
  const e = entry(best), n = lead(S.date), d = String(+S.date.slice(8));
  $('sheet').className = 'sheet ' + tone(S.date);
  $('mon').textContent = `${+S.date.slice(0, 4)}년 ${+S.date.slice(5, 7)}월`;
  $('num').textContent = d;
  $('num').parentElement.className = 'big' + (d.length > 1 ? ' two' : '');
  $('dow').textContent = '일월화수목금토'[dow(S.date)] + '요일';
  $('q').textContent = S.tab === 'rise' ? '해돋이가 가장 잘 보일 곳' : '노을이 가장 잘 보일 곳';
  $('pick').textContent = pts(e) < 0 ? '예보 준비 중' : best.name;
  $('a').textContent = pts(e) < 0 ? '' : `${hhmm(e.t * 6e4)}에 ${S.tab === 'rise' ? '뜹니다' : '집니다'}. 예보 ${e.v[0] + e.v[1] + e.v[2]}개 중 ${e.v[0]}개에서 또렷합니다.` + (pts(e) < 0.45 ? ' 전국이 대체로 흐립니다.' : '') + (n >= 3 ? ` ${n}일 남아 바뀔 수 있습니다.` : '');
}

/* ---------- 장면 ---------- */
const span = () => (S.tab === 'rise' ? [-40, 70] : [-70, 40]);
async function renderStage(reset) {
  const s = find(S.id);
  const token = (renderStage.token = {});
  $('place').textContent = s.name;
  let h;
  let town;
  try { [h, town] = await Promise.all([horizonOf(s), townOf(s)]); } catch { return say('지형 자료를 불러오지 못했습니다. 새로고침해 주세요.'); }
  if (token !== renderStage.token) return;
  say('');
  const [a, b] = span();
  $('t').min = a; $('t').max = b; $('t').step = 0.25;
  {
    const ev = sunEvents(S.date, s.lat, s.lon, (x) => skyline(h, x))[S.tab];
    const e = entry(s);
    cur = { s, h, t0: ev, e };
    if (S.outcome == null || !e?.v?.[S.outcome]) S.outcome = e?.v ? e.v.indexOf(Math.max(...e.v)) : 0;
    $('odds').replaceChildren(...OUT.map((t, k) => {
      const q = el('button', '', t);
      q.append(el('b', '', e?.v ? `${e.v[k]}개` : '없음'));
      q.disabled = !!e?.v && !e.v[k];
      q.setAttribute('aria-pressed', k === S.outcome);
      q.onclick = () => { S.outcome = k; S.real = false; renderStage(false); };
      return q;
    }));
    $('verdict').textContent = verdict(e);
    if (scene) {
      scene.setHorizon(h, town);
      const c = e?.b?.[S.outcome] ?? [[8, 15, 25], [35, 40, 25], [80, 75, 40]][S.outcome];
      Object.assign(scene.state, { cloud: c.map((x) => x / 100), cover: [-0.85, 0.15, 1][S.outcome], grey: [0, 0.15, 0.82][S.outcome], vis: Math.min(60, Math.max(3, e?.vis ?? 25)), wind: Math.min(14, e?.wind ?? 4), seed: 1 + (parseInt(S.date.slice(8), 10) * 7 + s.lat * 100) % 50 });
    }
    if (reset) { S.t = S.tab === 'rise' ? 4 : -6; face(); }
    const az = Math.round(apparentSun(ev, s.lat, s.lon).az);
    $('road').href = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${s.lat},${s.lon}&heading=${az}&pitch=5&fov=80`;
    const ph = photos[s.id];
    $('shot').hidden = !ph;
    if (!ph) S.real = false;
    showReal();
  }
  $('t').value = S.t;
  tick();
}
const drawn = () => { if (S.real) { S.real = false; showReal(); } }; // 사진에서 그림으로 돌아간다
function showReal() {
  const ph = photos[S.id];
  $('real').hidden = !S.real;
  $('shot').setAttribute('aria-pressed', S.real);
  if (!S.real || !ph) return;
  $('photo').src = `photos/${S.id}.jpg`;
  $('photo').alt = `${find(S.id).name} 사진`;
  const a = el('a', '', `${ph.by}, ${ph.lic}`); a.href = ph.page; a.target = '_blank'; a.rel = 'noopener';
  $('credit').replaceChildren('사진 ', a, ' (크기 줄임)');
}
function face() {
  if (!scene || !cur) return;
  const s = apparentSun(cur.t0 + (S.tab === 'rise' ? 1 : -1) * 15 * 6e4, cur.s.lat, cur.s.lon);
  const tall = $('sky').clientHeight > $('sky').clientWidth;
  const sky = Math.max(0, skyline(cur.h, s.az));
  scene.view = { yaw: s.az, pitch: (tall ? 6 : 4.5) + sky, fov: tall ? 40 : 30 };
  $('zoom').textContent = '해 확대';
}
function tick() {
  if (!cur) return;
  const ms = cur.t0 + S.t * 6e4;
  $('clock').textContent = hhmm(ms);
  const s = apparentSun(ms, cur.s.lat, cur.s.lon);
  if (scene) { scene.state.sunAz = s.az; scene.state.sunEl = s.alt; }
}
function say(t) { $('msg').hidden = !t; $('msg').textContent = t; }

/* ---------- 내 자리 ---------- */
let map;
async function openMap() {
  $('dmsg').textContent = '지도를 움직여 설 자리를 빨간 점에 맞추세요.';
  $('dlg').showModal();
  if (!map) {
    const L = await import('../vendor/leaflet/leaflet-src.esm.js');
    const s = find(S.id);
    map = L.map('map', { zoomControl: true }).setView([s.lat, s.lon], 14);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  }
  map.invalidateSize();
}
const where = () => new Promise((ok, no) => (navigator.geolocation ? navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lon: p.coords.longitude }), no, { timeout: 10000, maximumAge: 6e5 }) : no()));
async function tile(z, x, y) {
  const r = await fetch(TILE_URL(z, x, y));
  if (!r.ok) return null;
  const b = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(b, 0, 0);
  const d = g.getImageData(0, 0, 256, 256).data, a = new Float32Array(65536);
  for (let i = 0; i < 65536; i++) a[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
  return a;
}
const dem = new Dem(tile);
async function makeCustom(lat, lon) {
  const horizon = await buildHorizon(dem, lat, lon);
  const s = { id: 'me', name: '내가 찍은 자리', area: `해발 ${Math.round(horizon.ground)}m`, lat, lon, horizon, for: ['rise', 'set'] };
  {
    s.fc = { rise: {}, set: {} };
    const mid = fc.dates[fc.dates.length >> 1];
    const one = async (kind) => {
      const p = sightPoints(lat, lon, horizon, mid, kind);
      if (!p) return;
      const [lo, mi] = await Promise.all([json(ensembleUrl([p.low], 'low')), json(ensembleUrl([p.mid], 'mid'))]).then((x) => x.map(parseEnsemble));
      const g = await ground;
      for (const d of fc.dates) {
        const t = sightPoints(lat, lon, horizon, d, kind)?.t;
        if (t == null) continue;
        const j = judge(lo, mi, judgeTime(t, kind));
        s.fc[kind][d] = { t: t / 6e4, ...(j && { v: [j.clear, j.part, j.hidden], b: j.by }), ...groundAt(g, t) };
      }
    };
    const ground = json(groundUrl([[lat, lon]]));
    await Promise.all([one('rise'), one('set')]);
  }
  return s;
}
async function useMine(lat, lon) {
  S.custom = await makeCustom(lat, lon);
  S.id = 'me'; S.outcome = null;
  update(true);
}

/* ---------- 공유 그림 ---------- */
async function saveImage() {
  if (!scene || !cur) return;
  const W = 1080, H = 1350, e = cur.e, v = { ...scene.view };
  scene.view = { ...v, fov: 40, pitch: 10.5 + Math.max(0, skyline(cur.h, v.yaw)) };
  scene.render(W, H);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.drawImage($('sky'), 0, 0);
  scene.view = v;
  const F = '"Gothic A1","Apple SD Gothic Neo",sans-serif', hot = { sun: '#d5201c', sat: '#1c4aa8' }[tone(S.date)] ?? '#111';
  // 일력 한 장: 위는 날짜, 아래는 그날 볼 하늘
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, 520); g.fillStyle = '#d5201c'; g.fillRect(0, 0, W, 26);
  g.fillStyle = hot; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  g.font = `800 38px ${F}`; g.fillText(`${+S.date.slice(5, 7)}월`, 225, 110);
  g.font = `900 330px ${F}`; g.fillText(String(+S.date.slice(8)), 215, 385, 330);
  g.font = `800 38px ${F}`; g.fillText('일월화수목금토'[dow(S.date)] + '요일', 225, 465);
  g.fillStyle = '#cfcfcf'; g.fillRect(430, 80, 2, 390);
  g.fillStyle = '#111'; g.textAlign = 'left';
  g.font = `600 38px ${F}`; g.fillText(`${cur.s.area} ${LABEL[S.tab]} ${hhmm(cur.t0)}`, 480, 130, 540);
  g.font = `900 76px ${F}`; g.fillText(cur.s.name, 476, 226, 550);
  if (e?.v) {
    const n = e.v[0] + e.v[1] + e.v[2];
    g.font = `900 100px ${F}`; g.fillStyle = '#d5201c'; g.fillText(e.v[0], 476, 385); const x = 476 + g.measureText(e.v[0]).width;
    g.fillStyle = '#111'; g.font = `600 38px ${F}`; g.fillText(`/ ${n}개 예보에서 또렷`, x + 16, 385, 1020 - x);
    g.fillStyle = '#e2e2e2'; g.fillRect(480, 420, 540, 14); g.fillStyle = '#d5201c'; g.fillRect(480, 420, (540 * e.v[0]) / n, 14); g.fillStyle = '#efa19b'; g.fillRect(480 + (540 * e.v[0]) / n, 420, (540 * e.v[1]) / n, 14);
  }
  g.fillStyle = '#fff'; g.fillRect(0, H - 62, W, 62); g.fillStyle = '#111'; g.font = `400 25px ${F}`;
  g.fillText('예보로 그린 상상도. ECMWF, Open-Meteo', 40, H - 22); g.textAlign = 'right'; g.font = `900 30px ${F}`; g.fillText('해보일까', W - 40, H - 21);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
  const file = new File([blob], `해보일까_${cur.s.name}_${S.date}.jpg`, { type: 'image/jpeg' });
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], text: `${cur.s.name}, ${verdict(e)}`, url: location.href }); return; } catch (x) { if (x.name === 'AbortError') return; }
  }
  const a = el('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------- 연결 ---------- */
function writeHash() {
  const s = find(S.id);
  const who = S.id === 'me' ? `@${s.lat.toFixed(4)},${s.lon.toFixed(4)}` : S.id;
  history.replaceState(null, '', `#${S.tab}/${S.date}/${who}`);
}
function update(reset) {
  const l = pool();
  if (!l.some((s) => s.id === S.id)) { S.id = l[0].id; S.outcome = null; reset = true; }
  document.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === S.tab));
  renderDates(); renderAnswer(); renderList(); renderStage(reset); writeHash();
}
function bind() {
  document.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => {
    S.tab = b.dataset.tab; S.id = null; S.outcome = null; play(false);
    if (!fc.dates.includes(S.date)) S.date = fc.dates.find((d) => lead(d) >= 0) ?? fc.dates.at(-1);
    update(true);
  }));
  $('t').oninput = (e) => { play(false); drawn(); S.t = +e.target.value; tick(); };
  $('play').onclick = () => { drawn(); play(!S.playing); };
  $('face').onclick = () => { drawn(); face(); };
  $('zoom').onclick = () => { if (!scene) return; drawn(); const s = scene.state; if (scene.view.fov > 12) { scene.view = { yaw: s.sunAz, pitch: Math.max(1.2, s.sunEl), fov: 9 }; $('zoom').textContent = '넓게'; } else face(); };
  $('save').onclick = saveImage;
  $('mine').onclick = openMap;
  $('shot').onclick = () => { S.real = !S.real; showReal(); };
  $('here').onclick = async () => { try { const p = await where(); map.setView([p.lat, p.lon], 15); } catch { $('dmsg').textContent = '현재 위치를 알 수 없습니다. 지도를 직접 움직여 주세요.'; } };
  $('go').onclick = async () => {
    const c = map.getCenter(); $('go').disabled = true; $('dmsg').textContent = '주변 산과 예보를 계산하고 있습니다. 몇 초 걸립니다.';
    try { await useMine(c.lat, c.lng); $('dlg').close(); $('stage').scrollIntoView({ block: 'nearest' }); }
    catch (e) { console.error(e); $('dmsg').textContent = '자료를 불러오지 못했습니다. 잠시 뒤 다시 눌러 주세요.'; }
    $('go').disabled = false;
  };
  $('near').onclick = async () => {
    if (S.near) S.near = null; else try { S.near = await where(); } catch { $('near').textContent = '위치를 알 수 없음'; return; }
    $('near').setAttribute('aria-pressed', !!S.near); renderList();
  };
  // 둘러보기
  const c = $('sky'), ptr = new Map(); let gap = 0;
  const turn = (dx, dy) => { const v = scene.view, k = v.fov / c.clientHeight; v.yaw -= dx * k; v.pitch = Math.max(-4, Math.min(50, v.pitch + dy * k)); };
  const zoom = (f) => { const v = scene.view; v.fov = Math.max(6, Math.min(75, v.fov * f)); };
  c.onpointerdown = (e) => { ptr.set(e.pointerId, [e.clientX, e.clientY]); c.setPointerCapture(e.pointerId); gap = 0; };
  c.onpointermove = (e) => {
    const p = ptr.get(e.pointerId); if (!p || !scene) return;
    if (ptr.size === 1) turn(e.clientX - p[0], e.pointerType === 'touch' ? 0 : e.clientY - p[1]);
    ptr.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptr.size === 2) { const [a, b] = [...ptr.values()], g = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) zoom(gap / g); gap = g; }
  };
  c.onpointerup = c.onpointercancel = (e) => { ptr.delete(e.pointerId); gap = 0; };
  c.addEventListener('wheel', (e) => { if (!e.ctrlKey || !scene) return; e.preventDefault(); zoom(1 + e.deltaY * 0.005); }, { passive: false });
  c.onkeydown = (e) => { const d = { ArrowLeft: [30, 0], ArrowRight: [-30, 0], ArrowUp: [0, 20], ArrowDown: [0, -20] }[e.key]; if (d && scene) { e.preventDefault(); turn(...d); } };
}
function play(on) { S.playing = on; $('play').className = on ? 'on' : ''; $('play').setAttribute('aria-label', on ? '멈춤' : '재생'); play.last = 0; if (on && S.t >= +$('t').max - 0.5) S.t = +$('t').min; }
function step(t) {
  if (!S.playing) return;
  const dt = play.last ? Math.min(100, t - play.last) : 0; play.last = t;
  S.t += (dt / 1000) * 5;
  if (S.t >= +$('t').max) { S.t = +$('t').max; play(false); }
  $('t').value = S.t; tick();
}

async function main() {
  try { [spots, fc] = await Promise.all([json('data/spots.json'), json('data/forecast.json')]); }
  catch { $('q').textContent = '예보를 불러오지 못했습니다'; $('a').textContent = '인터넷 연결을 확인하고 새로고침해 주세요.'; return; }
  photos = await json('data/photos.json').catch(() => ({}));
  const [tab, date, who] = decodeURIComponent(location.hash.slice(1)).split('/');
  if (['rise', 'set'].includes(tab)) S.tab = tab;
  const ok = fc.dates.filter((d) => lead(d) >= 0);
  S.date = ok.includes(date) ? date : ok.includes(NEW_YEAR) ? NEW_YEAR : ok[1] ?? ok[0] ?? fc.dates.at(-1);
  S.outcome = null;
  try { scene = new Scene($('sky')); } catch (e) { console.error(e); $('tools').hidden = true; }
  bind();
  S.id = who && spots.some((s) => s.id === who) ? who : null;
  update(true);
  if (!scene) say('이 기기에서는 그림을 볼 수 없습니다. 아래 표는 그대로 쓸 수 있습니다.');
  if (scene) scene.start(step); else { const f = (t) => { step(t); requestAnimationFrame(f); }; requestAnimationFrame(f); }
  const age = (Date.now() - fc.made) / 36e5;
  $('made').textContent = `예보를 마지막으로 받은 때: ${kstDate(fc.made)} ${hhmm(fc.made)}` + (age > 18 ? '. 갱신이 늦어지고 있어 최신 예보와 다를 수 있습니다.' : '');
  if (who?.startsWith('@')) { const [la, lo] = who.slice(1).split(',').map(Number); if (la > 32 && la < 44 && lo > 123 && lo < 133) useMine(la, lo).catch(console.error); }
}
main();
