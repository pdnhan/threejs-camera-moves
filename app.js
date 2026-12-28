// Camera moves in three.js: page logic.
// Contract: moves.js exports MOVES and FAMILIES; stage.js exports createStage(),
// whose draw(move, t, canvas, {pixelRatio}) returns the s object and drawRig(move, t, canvas, orbit).
import { MOVES, FAMILIES, HELPERS, CONSTANTS } from './moves.js';

const DEFAULT_ID = 'dolly-zoom';
const AUDIO_IDS = new Set(['j-cut', 'l-cut', 'smash-cut']);
const AUDIO_NOTE = 'Only J-cut, L-cut and smash cut use sound';
const AUDIO_SUPPORTED = !!(window.AudioContext || window.webkitAudioContext);
const STEPS = 40;               // samples for the picture and sound timeline
const THUMB_W = 320;
const THUMB_H = 180;
const BUDGET_MS = 6;            // thumbnail time budget per frame
const MIN_THUMBS = 1;
const MAX_THUMBS = 6;
const SEEK_STEP = 0.02;
const ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z" fill="currentColor"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4.5h4v15H6zM14 4.5h4v15h-4z" fill="currentColor"/></svg>';

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const $ = (id) => document.getElementById(id);
const byId = new Map(MOVES.map((m) => [m.id, m]));
const clamp01 = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

const el = {
  player: $('player'),
  shot: $('shot'),
  rig: $('rig'),
  tag: $('tag'),
  tagText: $('tag-text'),
  loading: $('loading'),
  error: $('error'),
  resetOrbit: $('reset-orbit'),
  play: $('play'),
  prev: $('prev'),
  next: $('next'),
  scrub: $('scrub'),
  speed: $('speed'),
  sound: $('sound'),
  timeline: $('timeline'),
  tlHead: $('tl-head'),
  name: $('move-name'),
  aka: $('move-aka'),
  text: $('move-text'),
  use: $('move-use'),
  prompt: $('prompt-text'),
  copyPrompt: $('copy-prompt'),
  code: $('code-body'),
  copyCode: $('copy-code'),
  copyStatus: $('copy-status'),
  filters: $('filters'),
  search: $('search'),
  count: $('count'),
  library: $('library'),
  empty: $('empty'),
  emptyQuery: $('empty-query'),
  clearSearch: $('clear-search'),
};

const st = {
  stage: null,
  move: null,
  t: 0,
  playing: !reduceMotion.matches,   // starts paused when the user prefers reduced motion
  resumeOnShow: false,
  speed: 1,
  sound: false,
  audio: null,
  pr: Math.min(window.devicePixelRatio || 1, 1.5),
  orbit: { az: 0, el: 0, zoom: 0 },
  frames: 0,
  loaded: false,
  shotError: false,
  loggedErrors: new Set(),
  codeText: '',
  family: 'all',
  query: '',
  tiles: [],
  sections: [],
  tlVisible: false,
  rr: 0,
  tinyCanvas: null,
};

// ---------- small helpers ----------

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// Strip the common indentation of a function's source so the code block starts at column 0.
function dedent(src) {
  const lines = src.replace(/\t/g, '  ').split('\n');
  const body = lines.slice(1).filter((l) => l.trim());
  const cut = body.length ? Math.min(...body.map((l) => l.match(/^ */)[0].length)) : 0;
  return lines.map((l, i) => (i ? l.slice(cut) : l)).join('\n').replace(/\s+$/, '');
}

// Light syntax colouring. Each piece is escaped before it goes into innerHTML, and the
// token regex runs on the raw source so entities are never mistaken for numbers.
const TOKEN = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(\b(?:0x[\da-fA-F]+|\d+(?:\.\d+)?(?:e[+-]?\d+)?)\b)|(\b(?:const|let|var|function|return|if|else|for|while|of|in|new|true|false|null|undefined|this|export|import|from|class|typeof|break|continue)\b)/g;

// Adds the helpers a move calls (and the ones those call), so copied code runs by itself.
function standalone(run) {
  const uses = (code, name) => new RegExp(`\\b${name}\\b`).test(code);
  const found = new Set();
  const visit = (code) => {
    for (const [name, fn] of Object.entries(HELPERS)) {
      if (!found.has(name) && uses(code, name)) {
        found.add(name);
        visit(fn.toString());
      }
    }
  };
  visit(run);
  const fns = Object.keys(HELPERS).filter((n) => found.has(n)).map((n) => HELPERS[n].toString());
  const all = [run, ...fns].join('\n');
  const num = (v) => String(Math.round(v * 100) / 100);
  const consts = Object.entries(CONSTANTS).filter(([name]) => uses(all, name)).map(([name, v]) => {
    if (name === 'DEG') return 'const DEG = Math.PI / 180;';
    if (name === 'TAU') return 'const TAU = Math.PI * 2;';
    if (v.points) {
      const pts = v.points.map((p) => `  new THREE.Vector3(${num(p.x)}, ${num(p.y)}, ${num(p.z)}),`).join('\n');
      return `const ${name} = new THREE.CatmullRomCurve3([\n${pts}\n]);`;
    }
    return `const ${name} = ${JSON.stringify(v)};`;
  });
  const extra = [consts.join('\n'), ...fns].filter(Boolean);
  return `function ${run}` + (extra.length ? `\n\n// Helpers\n${extra.join('\n\n')}` : '');
}

function highlight(src) {
  let out = '';
  let last = 0;
  for (const m of src.matchAll(TOKEN)) {
    out += esc(src.slice(last, m.index));
    const cls = m[1] ? 'tok-c' : m[2] ? 'tok-s' : m[3] ? 'tok-n' : 'tok-k';
    out += `<span class="${cls}">${esc(m[0])}</span>`;
    last = m.index + m[0].length;
  }
  return out + esc(src.slice(last));
}

function showError(msg) {
  el.error.textContent = msg;
  el.error.hidden = false;
}

function clearError() {
  el.error.hidden = true;
  el.error.textContent = '';
}

function drawFailed(m, err) {
  if (!st.loggedErrors.has(m.id)) {
    st.loggedErrors.add(m.id);
    console.error(`Shot "${m.id}" failed to draw`, err);
  }
  st.shotError = true;
  const detail = err && err.message ? ` ${err.message}` : '';
  showError(`The shot "${m.name}" could not be drawn.${detail}`);
}

function sizeCanvas(c, pr) {
  const cssW = c.clientWidth;
  if (!cssW) return;                 // hidden: keep the last backing size
  const w = Math.max(2, Math.round(cssW * pr));
  const h = Math.max(2, Math.round((w * 9) / 16));
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
}

// ---------- transport and state ----------

function renderTransport() {
  el.play.innerHTML = st.playing ? `${ICON_PAUSE}<span>Pause</span>` : `${ICON_PLAY}<span>Play</span>`;
}

function setPlaying(on) {
  st.playing = on;
  renderTransport();
  if (!on) driveAudio(null);         // silent when paused
}

function step(dir) {
  const i = MOVES.indexOf(st.move);
  const n = MOVES.length;
  choose(MOVES[(i + dir + n) % n]);
}

function resetOrbit() {
  st.orbit = { az: 0, el: 0, zoom: 0 };
}

// ---------- drawing ----------

function updateTag() {
  let txt = '';
  try {
    txt = st.move.tag ? String(st.move.tag(st.t) ?? '') : '';
  } catch {
    txt = '';
  }
  el.tag.hidden = !txt;
  if (el.tagText.textContent !== txt) el.tagText.textContent = txt;
}

function drawShot() {
  sizeCanvas(el.shot, st.pr);
  let s;
  try {
    s = st.stage.draw(st.move, st.t, el.shot, { pixelRatio: st.pr });
  } catch (err) {
    drawFailed(st.move, err);
    return null;
  }
  if (st.shotError) {
    st.shotError = false;
    clearError();
  }
  if (!st.loaded) {
    st.loaded = true;
    el.loading.hidden = true;
  }
  updateTag();
  return s;
}

function drawRig() {
  sizeCanvas(el.rig, st.pr);
  try {
    st.stage.drawRig(st.move, st.t, el.rig, st.orbit);
  } catch (err) {
    drawFailed(st.move, err);
  }
}

function drawTile(tile) {
  const m = tile.move;
  const dur = m.dur || 5;
  // First pass at t = .45, then the thumbnail runs live at real speed, offset per tile.
  const t = tile.drawn ? ((performance.now() / 1000) / dur + tile.phase) % 1 : 0.45;
  try {
    st.stage.draw(m, t, tile.canvas, { pixelRatio: 1 });
  } catch (err) {
    if (!st.loggedErrors.has(m.id)) {
      st.loggedErrors.add(m.id);
      console.error(`Thumbnail "${m.id}" failed to draw`, err);
    }
  }
  tile.drawn = true;
}

// Round-robin over visible thumbnails within a time budget. Never-drawn visible tiles go first.
function drawThumbs() {
  const visible = st.tiles.filter((tile) => tile.visible);
  if (!visible.length) return;
  const still = reduceMotion.matches;
  const start = performance.now();
  let n = 0;
  while (n < MAX_THUMBS) {
    let tile = visible.find((x) => !x.drawn);
    if (!tile) {
      if (still) break;
      tile = visible[st.rr++ % visible.length];
    }
    drawTile(tile);
    n++;
    if (n >= MIN_THUMBS && performance.now() - start >= BUDGET_MS) break;
  }
}

// ---------- sound ----------

function fadeEdges(data, rate, secs) {
  const f = Math.min(data.length / 2, secs * rate);
  for (let i = 0; i < f; i++) {
    const w = i / f;
    data[i] *= w;
    data[data.length - 1 - i] *= w;
  }
}

// Bed A: soft daytime tone. A gentle chord with a slow swell, plus sparse short chirps.
function dayBed(data, rate, ch) {
  const dur = data.length / rate;
  const chord = [261.63, 329.63, 392.0, 523.25];
  const chirps = [0.6, 2.2, 3.1, 4.7, 5.5, 7.2];
  for (let i = 0; i < data.length; i++) {
    const t = i / rate;
    let v = 0;
    chord.forEach((f, k) => {
      const swell = 0.5 + 0.5 * Math.sin(2 * Math.PI * (t / dur) * (1 + (k % 2)) + ch);
      v += Math.sin(2 * Math.PI * f * t + k) * 0.035 * swell;
    });
    for (const c of chirps) {
      const d = t - c;
      if (d >= 0 && d < 0.12) {
        const phase = 2 * Math.PI * (2600 * d + (1600 * d * d) / (2 * 0.12));
        v += Math.sin(phase) * 0.05 * Math.exp(-d * 30);
      }
    }
    data[i] = v;
  }
  fadeEdges(data, rate, 0.5);
}

// Bed B: sea. Filtered noise with a slow swell that completes two cycles per loop.
function seaBed(data, rate, ch) {
  const dur = data.length / rate;
  let lp = 0;
  for (let i = 0; i < data.length; i++) {
    const t = i / rate;
    lp += (Math.random() * 2 - 1 - lp) * 0.04;
    const swell = 0.55 + 0.45 * Math.sin((2 * Math.PI * 2 * t) / dur + ch * 0.5);
    data[i] = lp * swell * 2.5;
  }
  fadeEdges(data, rate, 0.6);
}

function makeBed(ctx, seconds, fill) {
  const rate = ctx.sampleRate;
  const buf = ctx.createBuffer(2, Math.round(seconds * rate), rate);
  for (let c = 0; c < 2; c++) fill(buf.getChannelData(c), rate, c);
  return buf;
}

// Created only from the sound toggle click.
function ensureAudio() {
  if (st.audio) return st.audio;
  if (!AUDIO_SUPPORTED) return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = new Ctx();
  const master = ctx.createGain();
  master.gain.value = 0.9;
  master.connect(ctx.destination);
  const gainA = ctx.createGain();
  gainA.gain.value = 0;
  gainA.connect(master);
  const gainB = ctx.createGain();
  gainB.gain.value = 0;
  gainB.connect(master);
  const bedA = ctx.createBufferSource();
  bedA.buffer = makeBed(ctx, 8, dayBed);
  bedA.loop = true;
  bedA.connect(gainA);
  bedA.start();
  const bedB = ctx.createBufferSource();
  bedB.buffer = makeBed(ctx, 10, seaBed);
  bedB.loop = true;
  bedB.connect(gainB);
  bedB.start();
  st.audio = { ctx, gainA, gainB };
  return st.audio;
}

// Bed levels follow s.audio while playing with sound on; otherwise both go to zero.
function driveAudio(s) {
  const a = st.audio;
  if (!a) return;
  const live = !!(s && s.audio && st.playing && st.sound && st.move && AUDIO_IDS.has(st.move.id));
  const now = a.ctx.currentTime;
  a.gainA.gain.setTargetAtTime(live ? clamp01(s.audio.a) : 0, now, 0.03);
  a.gainB.gain.setTargetAtTime(live ? clamp01(s.audio.b) : 0, now, 0.03);
}

function toggleSound() {
  if (!st.move || !AUDIO_IDS.has(st.move.id)) return;
  st.sound = !st.sound;
  if (st.sound) {
    const a = ensureAudio();
    if (!a) st.sound = false;
    else if (a.ctx.state === 'suspended') a.ctx.resume();
  }
  renderSound();
}

function renderSound() {
  const has = AUDIO_IDS.has(st.move.id) && AUDIO_SUPPORTED;
  const on = has && st.sound;
  el.sound.disabled = !has;
  el.sound.setAttribute('aria-pressed', String(on));
  el.sound.textContent = on ? 'Sound on' : 'Sound off';
  if (!AUDIO_IDS.has(st.move.id)) el.sound.title = AUDIO_NOTE;
  else if (!AUDIO_SUPPORTED) el.sound.title = 'Sound is not supported in this browser';
  else el.sound.title = 'Bed A is a daytime tone, bed B is sea. Both follow the shot.';
}

// ---------- picture and sound timeline ----------

// Sample the shot STEPS times on selection: picture from post.mix, sound from audio.a/b.
function sampleCut(m) {
  if (!st.tinyCanvas) {
    st.tinyCanvas = document.createElement('canvas');
    st.tinyCanvas.width = 16;
    st.tinyCanvas.height = 9;
  }
  const out = { pa: [], pb: [], sa: [], sb: [] };
  for (let i = 0; i < STEPS; i++) {
    const t = (i + 0.5) / STEPS;
    let s = null;
    try {
      s = st.stage.draw(m, t, st.tinyCanvas, { pixelRatio: 1 });
    } catch (err) {
      console.error(`Timeline sample failed for "${m.id}"`, err);
    }
    const mix = clamp01(s && s.post ? s.post.mix : 0);
    out.pa.push(1 - mix);
    out.pb.push(mix);
    out.sa.push(clamp01(s && s.audio ? s.audio.a : 0));
    out.sb.push(clamp01(s && s.audio ? s.audio.b : 0));
  }
  return out;
}

function refreshTimeline() {
  const m = st.move;
  const show = !!m && !!st.stage && AUDIO_IDS.has(m.id);
  st.tlVisible = show;
  el.timeline.hidden = !show;
  if (!show) return;
  const data = sampleCut(m);
  for (const [lane, values] of Object.entries(data)) {
    const host = el.timeline.querySelector(`[data-lane="${lane}"]`);
    host.textContent = '';
    for (const v of values) {
      const cell = document.createElement('i');
      cell.style.setProperty('--v', v.toFixed(3));
      host.append(cell);
    }
  }
  el.tlHead.style.setProperty('--t', st.t.toFixed(4));
}

function seekFromTimeline(e) {
  const cells = el.timeline.querySelector('.tl-cells');
  if (!cells || el.timeline.hidden) return;
  const r = cells.getBoundingClientRect();
  if (!r.width) return;
  setPlaying(false);
  st.t = clamp01((e.clientX - r.left) / r.width);
}

// ---------- selecting and routing ----------

function renderMove(m) {
  el.name.textContent = m.name;
  el.aka.textContent = m.aka || '';
  el.aka.hidden = !m.aka;
  el.text.textContent = m.text;
  el.use.textContent = m.use;
  el.prompt.textContent = m.prompt;
  st.codeText = standalone(dedent(m.run.toString()));
  el.code.innerHTML = highlight(st.codeText);
}

function renderSelection() {
  for (const tile of st.tiles) {
    if (tile.move === st.move) tile.btn.setAttribute('aria-current', 'true');
    else tile.btn.removeAttribute('aria-current');
  }
}

function select(m, { scroll = false } = {}) {
  st.move = m;
  st.t = 0;
  resetOrbit();
  el.scrub.value = '0';
  renderMove(m);
  renderSelection();
  renderSound();
  refreshTimeline();
  if (scroll) {
    el.player.scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' });
  }
}

// Used by tiles, prev and next: loads the move and writes the hash.
function choose(m, opts) {
  select(m, opts);
  if (location.hash !== '#' + m.id) location.hash = m.id;
}

function routeFromHash() {
  let id = '';
  try {
    id = decodeURIComponent(location.hash.slice(1));
  } catch {
    id = '';
  }
  const m = byId.get(id) || byId.get(DEFAULT_ID);
  if (m !== st.move) select(m);
}

// ---------- library ----------

function chip(id, label, n) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'chip';
  b.id = 'filter-' + id;
  b.dataset.family = id;
  b.setAttribute('aria-pressed', String(id === 'all'));
  b.append(label + ' ');
  const count = document.createElement('span');
  count.className = 'n';
  count.textContent = String(n);
  b.append(count);
  return b;
}

function buildLibrary() {
  el.filters.append(
    chip('all', 'All', MOVES.length),
    ...FAMILIES.map((f) => chip(f.id, f.name, MOVES.filter((m) => m.family === f.id).length)),
  );

  let index = 0;
  for (const fam of FAMILIES) {
    const members = MOVES.filter((m) => m.family === fam.id);
    if (!members.length) continue;
    const section = document.createElement('section');
    section.className = 'family';
    section.id = 'family-' + fam.id;
    const h = document.createElement('h2');
    h.textContent = fam.name;
    const grid = document.createElement('div');
    grid.className = 'grid';
    const sectionTiles = [];
    for (const m of members) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tile';
      btn.id = 'tile-' + m.id;
      btn.dataset.id = m.id;
      const canvas = document.createElement('canvas');
      canvas.width = THUMB_W;
      canvas.height = THUMB_H;
      canvas.setAttribute('aria-hidden', 'true');
      const name = document.createElement('span');
      name.className = 'tile-name';
      name.textContent = m.name;
      btn.append(canvas, name);
      if (m.aka) {
        const aka = document.createElement('span');
        aka.className = 'tile-aka';
        aka.textContent = m.aka;
        btn.append(aka);
      }
      btn.addEventListener('click', () => choose(m, { scroll: true }));
      const tile = { move: m, btn, canvas, visible: false, drawn: false, phase: ((index++ * 0.137) % 1) };
      st.tiles.push(tile);
      sectionTiles.push(tile);
      grid.append(btn);
    }
    section.append(h, grid);
    el.library.append(section);
    st.sections.push({ id: fam.id, section, tiles: sectionTiles });
  }
}

function observeTiles() {
  if (!('IntersectionObserver' in window)) {
    st.tiles.forEach((t) => (t.visible = true));
    return;
  }
  const byCanvas = new Map(st.tiles.map((t) => [t.canvas, t]));
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const tile = byCanvas.get(e.target);
        if (tile) tile.visible = e.isIntersecting;
      }
    },
    { rootMargin: '200px 0px' },
  );
  st.tiles.forEach((t) => io.observe(t.canvas));
}

function applyFilter() {
  const plain = (x) => x.toLowerCase().replace(/-/g, ' '); // so "time lapse" finds Time-lapse
  const q = plain(st.query.trim());
  let shown = 0;
  for (const sec of st.sections) {
    const familyOk = st.family === 'all' || st.family === sec.id;
    let secShown = 0;
    for (const tile of sec.tiles) {
      const m = tile.move;
      const hay = plain(`${m.name} ${m.aka || ''} ${m.text}`);
      const ok = familyOk && (!q || hay.includes(q));
      tile.btn.hidden = !ok;
      if (ok) {
        secShown++;
        shown++;
      }
    }
    sec.section.hidden = secShown === 0;
  }
  el.empty.hidden = shown > 0;
  el.emptyQuery.textContent = st.query.trim();
  el.count.textContent = `Showing ${shown} of ${MOVES.length}`;
}

// ---------- copy ----------

async function copyText(text, btn) {
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
  }
  const label = btn.textContent;
  btn.textContent = ok ? 'Copied' : 'Copy failed';
  el.copyStatus.textContent = ok ? 'Copied to the clipboard.' : 'Copying failed. Select the text and copy it by hand.';
  clearTimeout(btn._resetTimer);
  btn._resetTimer = setTimeout(() => (btn.textContent = label), 1500);
}

// ---------- frame loop ----------

let lastNow = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0, (now - lastNow) / 1000));
  lastNow = now;
  if (document.hidden || !st.move) return;

  if (st.playing) st.t = (st.t + (dt * st.speed) / (st.move.dur || 5)) % 1;

  let s = null;
  if (st.stage) {
    const box = el.shot.getBoundingClientRect();
    const rigBox = el.rig.getBoundingClientRect();
    const seen = (b) => b.bottom > 0 && b.top < innerHeight;
    // Off screen, the move is still posed so the sound keeps following it, but nothing is rendered.
    s = seen(box) || !st.loaded ? drawShot() : st.stage.pose(st.move, st.t);
    if (st.frames % 2 === 0 && seen(rigBox)) drawRig();
  }
  st.frames++;
  driveAudio(s);

  el.scrub.value = String(Math.round(st.t * 1000));
  if (st.tlVisible) el.tlHead.style.setProperty('--t', st.t.toFixed(4));
  if (st.stage) drawThumbs();
}

// ---------- stage ----------

async function initStage() {
  const probe = document.createElement('canvas');
  if (!probe.getContext('webgl2') && !probe.getContext('webgl')) {
    el.loading.hidden = true;
    showError('This browser has no WebGL, so the shots cannot be drawn. The library, prompts and code still work.');
    return;
  }
  try {
    const mod = await import('./stage.js');
    st.stage = mod.createStage();
  } catch (err) {
    console.error('Stage failed to start', err);
    el.loading.hidden = true;
    showError('The 3D stage did not start. The library, prompts and code still work.');
    return;
  }
  refreshTimeline();
}

// ---------- events ----------

el.play.addEventListener('click', () => setPlaying(!st.playing));
el.prev.addEventListener('click', () => step(-1));
el.next.addEventListener('click', () => step(1));
el.scrub.addEventListener('input', () => {
  setPlaying(false);
  st.t = Number(el.scrub.value) / 1000;
});
el.speed.addEventListener('change', () => {
  st.speed = Number(el.speed.value) || 1;
});
el.sound.addEventListener('click', toggleSound);
el.copyPrompt.addEventListener('click', () => copyText(st.move.prompt, el.copyPrompt));
el.copyCode.addEventListener('click', () => copyText(st.codeText, el.copyCode));
el.timeline.addEventListener('pointerdown', seekFromTimeline);

el.filters.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-family]');
  if (!b) return;
  st.family = b.dataset.family;
  for (const c of el.filters.querySelectorAll('button')) {
    c.setAttribute('aria-pressed', String(c === b));
  }
  applyFilter();
});
el.search.addEventListener('input', () => {
  st.query = el.search.value;
  applyFilter();
});
el.clearSearch.addEventListener('click', () => {
  el.search.value = '';
  st.query = '';
  applyFilter();
  el.search.focus();
});

// Rig: drag to orbit. Wheel is deliberately not captured.
let drag = null;
el.rig.addEventListener('pointerdown', (e) => {
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  el.rig.setPointerCapture(e.pointerId);
  el.rig.classList.add('grabbing');
});
el.rig.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  st.orbit.az += (e.clientX - drag.x) * 0.012;
  st.orbit.el = Math.max(-0.9, Math.min(0.9, st.orbit.el + (e.clientY - drag.y) * 0.008));
  drag.x = e.clientX;
  drag.y = e.clientY;
});
const endDrag = (e) => {
  if (drag && e.pointerId === drag.id) {
    drag = null;
    el.rig.classList.remove('grabbing');
  }
};
el.rig.addEventListener('pointerup', endDrag);
el.rig.addEventListener('pointercancel', endDrag);
el.rig.addEventListener('dblclick', resetOrbit);
el.resetOrbit.addEventListener('click', resetOrbit);

// Keys: space, left/right, [ and ]. Up and down are left alone so the page scrolls.
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
  const tgt = e.target instanceof Element ? e.target : document.body;
  const control = tgt.matches('input, textarea, select, button, a[href], [contenteditable]');
  const typing =
    tgt.matches('textarea, select, [contenteditable]') ||
    (tgt.matches('input') && !tgt.matches('[type=range], [type=button], [type=checkbox], [type=radio]'));
  if (e.key === ' ' || e.key === 'Spacebar') {
    if (control) return;
    e.preventDefault();
    setPlaying(!st.playing);
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    if (tgt.matches('input, textarea, select, [contenteditable]')) return;
    e.preventDefault();
    setPlaying(false);
    st.t = clamp01(st.t + (e.key === 'ArrowRight' ? SEEK_STEP : -SEEK_STEP));
  } else if (e.key === '[' || e.key === ']') {
    if (typing) return;
    step(e.key === ']' ? 1 : -1);
  }
});

// Pause when the tab is hidden; resume only if it was playing.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (st.playing) {
      st.resumeOnShow = true;
      setPlaying(false);
    }
  } else if (st.resumeOnShow) {
    st.resumeOnShow = false;
    setPlaying(true);
  }
});

// ---------- boot ----------

function boot() {
  buildLibrary();
  observeTiles();
  applyFilter();
  renderTransport();
  routeFromHash();
  window.addEventListener('hashchange', routeFromHash);
  requestAnimationFrame(frame);
  initStage();
}

boot();
