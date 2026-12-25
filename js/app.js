import { Scene } from './scene.js';
import { unpackHorizon, buildHorizon, Dem, TILE_URL, skyline } from './horizon.js';
import { apparentSun, sunEvents, hhmm, kstDate, kstMidnight } from './sun.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const json = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); return r.json(); };
const NEW_YEAR = '2027-01-01';
const LABEL = { rise: '해돋이', set: '노을' };
// 하늘은 예보가 아니라 보는 사람이 고른다: [이름, 구름(낮음·중간·높음), 해를 가리는 정도, 잿빛, 시정 km]
const SKY = [['맑음', [0.04, 0.06, 0.12], -0.85, 0, 40], ['구름 조금', [0.1, 0.35, 0.3], -0.5, 0, 30], ['흐림', [0.85, 0.75, 0.4], 1, 0.82, 15]];
const S = { tab: 'rise', date: null, id: null, custom: null, sky: 1, t: 0, near: null, playing: false, real: false };
let spots, dates, scene, photos = {}, cur = null;
const horizons = new Map();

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
// 그날 해가 지형 위로 실제로 나타나는(사라지는) 시각과, 산이 없을 때와의 차이(분)
const times = new Map();
function sunAt(s, kind = S.tab, date = S.date) {
  const k = `${s.id}/${s.lat}/${kind}/${date}`;
  if (!times.has(k)) {
    const h = s.h, flat = sunEvents(date, s.lat, s.lon)[kind], t = h ? sunEvents(date, s.lat, s.lon, (a) => skyline(h, a))[kind] : flat;
    times.set(k, { t, late: Math.max(0, Math.round(((kind === 'rise' ? 1 : -1) * (t - flat)) / 6e4)) });
  }
  return times.get(k);
}
const order = (a, b) => (S.tab === 'rise' ? 1 : -1) * (sunAt(a).t - sunAt(b).t);
const km = (a, b) => { const r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r; return Math.hypot(x, y) * 6371; };

function pool() {
  const l = spots.filter((s) => s.for.includes(S.tab));
  l.sort((a, b) => (S.near ? km(S.near, a) - km(S.near, b) : order(a, b)));
  return S.custom ? [S.custom, ...l] : l;
}

/* ---------- 목록 ---------- */
const HOLIDAY = new Set(['2026-12-25', '2027-01-01']);
const dow = (d) => new Date(d + 'T12:00:00Z').getUTCDay();
const tone = (d) => (HOLIDAY.has(d) || dow(d) === 0 ? 'sun' : dow(d) === 6 ? 'sat' : '');
function renderDates() {
  $('dates').replaceChildren(...dates.map((d) => {
    const b = el('button', tone(d));
    b.append(el('small', '', lead(d) === 0 ? '오늘' : '일월화수목금토'[dow(d)]), String(+d.slice(8)));
    b.setAttribute('aria-pressed', d === S.date);
    b.setAttribute('aria-label', `${+d.slice(5, 7)}월 ${+d.slice(8)}일`);
    b.onclick = () => { S.date = d; update(true); };
    return b;
  }));
  const on = $('dates').querySelector('[aria-pressed=true]');
  if (on) $('dates').scrollLeft = on.offsetLeft - ($('dates').clientWidth - on.offsetWidth) / 2;
}
function renderList() {
  $('lh').textContent = S.near ? '가까운 곳부터' : S.tab === 'rise' ? '일찍 뜨는 곳부터' : '늦게 지는 곳부터';
  $('hs').textContent = S.tab === 'rise' ? '해 뜸' : '해 짐';
  $('rows').replaceChildren(...pool().map((s) => {
    const e = sunAt(s), tr = el('tr'), b = el('button', '', s.name);
    b.append(el('small', '', s.area + (S.near ? `, ${Math.round(km(S.near, s))}km` : '')));
    const go = () => { S.id = s.id; update(true); if (innerWidth < 900) $('stage').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); };
    tr.onclick = go;
    tr.setAttribute('aria-current', s.id === S.id);
    const a = el('td');
    a.append(b);
    tr.append(a, el('td', 'tm', hhmm(e.t)), el('td', 'n', e.late > 1 ? `산에 가려 ${e.late}분 ${S.tab === 'rise' ? '늦게' : '일찍'}` : ''));
    return tr;
  }));
}
function renderAnswer() {
  const best = spots.filter((s) => s.for.includes(S.tab)).sort(order)[0], d = String(+S.date.slice(8));
  $('sheet').className = 'sheet ' + tone(S.date);
  $('mon').textContent = `${+S.date.slice(0, 4)}년 ${+S.date.slice(5, 7)}월`;
  $('num').textContent = d;
  $('num').parentElement.className = 'big' + (d.length > 1 ? ' two' : '');
  $('dow').textContent = '일월화수목금토'[dow(S.date)] + '요일';
  $('q').textContent = S.tab === 'rise' ? '해가 가장 먼저 뜨는 곳' : '해가 가장 늦게 지는 곳';
  $('pick').textContent = best.name;
  $('a').textContent = `${hhmm(sunAt(best).t)}에 해가 ${S.tab === 'rise' ? '뜹니다' : '집니다'}. 명소 ${spots.filter((s) => s.for.includes(S.tab)).length}곳을 비교했습니다.`;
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
    s.h = h;
    const { t: ev, late } = sunAt(s);
    cur = { s, h, t0: ev };
    $('odds').replaceChildren(...SKY.map(([t], k) => {
      const q = el('button', '', t);
      q.setAttribute('aria-pressed', k === S.sky);
      q.onclick = () => { S.sky = k; S.real = false; renderStage(false); };
      return q;
    }));
    $('verdict').textContent = `${hhmm(ev)}에 해가 ${S.tab === 'rise' ? '뜹니다' : '집니다'}` + (late > 1 ? `, 산에 가려 ${late}분 ${S.tab === 'rise' ? '늦습니다' : '빠릅니다'}` : '');
    if (scene) {
      scene.setHorizon(h, town);
      const [, cloud, cover, grey, vis] = SKY[S.sky];
      Object.assign(scene.state, { cloud, cover, grey, vis, wind: 4, seed: 1 + Math.round(s.lat * 700) % 50 });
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
  const s = { id: 'me', h: horizon, name: '내가 찍은 자리', area: `해발 ${Math.round(horizon.ground)}m`, lat, lon, horizon, for: ['rise', 'set'] };
  return s;
}
async function useMine(lat, lon) {
  S.custom = await makeCustom(lat, lon);
  S.id = 'me';
  update(true);
}

/* ---------- 공유 그림 ---------- */
async function saveImage() {
  if (!scene || !cur) return;
  const W = 1080, H = 1350, v = { ...scene.view };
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
  g.font = `600 38px ${F}`; g.fillText(`${cur.s.area} ${LABEL[S.tab]}`, 480, 130, 540);
  g.font = `900 76px ${F}`; g.fillText(cur.s.name, 476, 226, 550);
  g.font = `900 100px ${F}`; g.fillStyle = '#d5201c'; g.fillText(hhmm(cur.t0), 476, 385);
  g.fillStyle = '#111'; g.font = `600 38px ${F}`; g.fillText(S.tab === 'rise' ? '해가 뜨는 시각' : '해가 지는 시각', 480, 440);
  g.fillStyle = '#fff'; g.fillRect(0, H - 62, W, 62); g.fillStyle = '#111'; g.font = `400 25px ${F}`;
  g.fillText('실제 지형으로 그린 그림. 날씨 예보가 아닙니다', 40, H - 22); g.textAlign = 'right'; g.font = `900 30px ${F}`; g.fillText('해보일까', W - 40, H - 21);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
  const file = new File([blob], `해보일까_${cur.s.name}_${S.date}.jpg`, { type: 'image/jpeg' });
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], text: `${cur.s.name} ${LABEL[S.tab]} ${hhmm(cur.t0)}`, url: location.href }); return; } catch (x) { if (x.name === 'AbortError') return; }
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
  if (!l.some((s) => s.id === S.id)) { S.id = l[0].id; reset = true; }
  document.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === S.tab));
  renderDates(); renderAnswer(); renderList(); renderStage(reset); writeHash();
}
function bind() {
  document.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => {
    S.tab = b.dataset.tab; S.id = null; play(false);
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
    const c = map.getCenter(); $('go').disabled = true; $('dmsg').textContent = '주변 산을 계산하고 있습니다. 몇 초 걸립니다.';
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
  try {
    spots = await json('data/spots.json');
    await Promise.all(spots.map(async (s) => { s.h = await horizonOf(s); }));
  } catch { $('q').textContent = '자료를 불러오지 못했습니다'; $('a').textContent = '인터넷 연결을 확인하고 새로고침해 주세요.'; return; }
  dates = Array.from({ length: 14 }, (_, i) => kstDate(Date.now() + i * 864e5));
  photos = await json('data/photos.json').catch(() => ({}));
  const [tab, date, who] = decodeURIComponent(location.hash.slice(1)).split('/');
  if (['rise', 'set'].includes(tab)) S.tab = tab;
  S.date = dates.includes(date) ? date : dates.includes(NEW_YEAR) ? NEW_YEAR : dates[1];
  try { scene = new Scene($('sky')); } catch (e) { console.error(e); $('tools').hidden = true; }
  bind();
  S.id = who && spots.some((s) => s.id === who) ? who : null;
  update(true);
  if (!scene) say('이 기기에서는 그림을 볼 수 없습니다. 아래 표는 그대로 쓸 수 있습니다.');
  if (scene) scene.start(step); else { const f = (t) => { step(t); requestAnimationFrame(f); }; requestAnimationFrame(f); }
  if (who?.startsWith('@')) { const [la, lo] = who.slice(1).split(',').map(Number); if (la > 32 && la < 44 && lo > 123 && lo < 133) useMine(la, lo).catch(console.error); }
}
main();
