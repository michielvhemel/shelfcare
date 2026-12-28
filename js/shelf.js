// De kast bij liggende iPhone: alle ruggen naast elkaar. Met twee vingers zoom je in tot de boeken en platen los
// van elkaar staan en je hun hoes in diepte ziet. Getekend met WebGL, zodat het ook met honderden soepel blijft.
import { h, clamp, reduceMotion, toast } from './util.js';
import { blobURL } from './store.js';
import { knownColors, colorOf } from './color.js';
import { holdable } from './press.js';
import { topLayer } from './sheet.js';
import { tilt, mustAsk, askMotion, resumeMotion, startMotion, stopMotion } from './motion.js';

const FAR = 900;       // afstand van je oog tot de voorste rug, in punten
const SPREAD = 62;     // ruimte tussen twee ruggen als je helemaal bent ingezoomd
const TURN = 0.16;     // zoveel draaien de hoezen dan extra naar je toe (radialen)
const OUT = { ms: 420, open: 330, z: 120, turn: 0.6, gap: 74 }; // een boek pakken: naar voren, iets naar je toe gedraaid, buren opzij
const SIDE = [360, 720]; // hoes als textuur: je ziet hem altijd schuin, dus de halve breedte volstaat
const KEEP_SIDES = 36, KEEP_SPINES = 240;
const PLAIN = [['#5B4A87', '#FBEACB'], ['#1F5C56', '#FBEACB'], ['#0E2A42', '#FBEACB'], ['#C8892A', '#1D1D1F'], ['#F2B8C6', '#5B4A87'], ['#2D3958', '#F7C9A0'], ['#7FB6BE', '#0E2A42'], ['#1D1D1F', '#FBEACB']];
const FONT = '-apple-system,BlinkMacSystemFont,Inter,system-ui,sans-serif';

const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => 1 - (1 - t) ** 3;
/** '#rrggbb' of 'rgb(r g b)' als drie getallen van 0 tot 1 */
const rgb = (css) => (css[0] === '#' ? [1, 3, 5].map((i) => parseInt(css.slice(i, i + 2), 16)) : css.match(/[\d.]+/g).map(Number)).map((v) => v / 255);
/** Vast getal van 0 tot 1 bij een boek of plaat, zodat hij er elke keer hetzelfde uitziet */
function chance(s) {
  let x = 2166136261;
  for (const c of String(s)) x = Math.imul(x ^ c.charCodeAt(0), 16777619);
  return ((x ^ (x >>> 13)) >>> 0) / 2 ** 32;
}

/** Hoe dik, hoog en diep iets is, ten opzichte van een platenhoes */
const recordSize = () => ({ thick: 12.5, high: 1, deep: 1 });
function bookSize(b) {
  const r = chance(b.id), high = 0.84 + 0.16 * chance(`${b.id}h`);
  return { thick: b.pages ? clamp(9 + b.pages / 28, 12, 32) : 15 + r * 10, high, deep: high * (b.ratio || 0.66) };
}

const VERT = `#version 300 es
in vec2 q; uniform vec3 o,u,v; uniform vec4 cam; uniform vec2 half_; uniform float mid; out vec2 t;
void main(){
  vec3 p=o+u*q.x+v*q.y; float w=cam.z-p.z, n=cam.z-300., f=cam.z+1500.;
  gl_Position=vec4(((p.x-cam.x)*cam.z+cam.x*w)/half_.x, ((p.y-cam.y)*cam.z+(cam.y+mid)*w)/half_.y, (w*(f+n)-2.*f*n)/(f-n), w);
  t=vec2(q.x,1.-q.y);
}`;
// kind 0 = platte rug, 1 = bolle rug van een boek, 2 = hoes, met de rug links, 3 = hoes met de rug rechts
const FRAG = `#version 300 es
precision mediump float;
in vec2 t; uniform sampler2D tex; uniform vec3 base; uniform float has,shine; uniform int kind; out vec4 c;
void main(){
  vec3 k=mix(base,texture(tex,t).rgb,has);
  if(kind<2){
    float e=abs(t.x-.5)*2.;
    k*= kind==1 ? 1.-.34*e*e*e : 1.-.26*smoothstep(.72,1.,e);
    k+= (kind==1?.10:.05)*exp(-pow((t.x-.36-shine*.5)*4.5,2.));
  } else {
    float d=kind==2?t.x:1.-t.x;
    k*=(1.-.2*d)*(1.-.22*exp(-d*26.));
    k+=.09*exp(-pow((t.x+t.y*.35-.65-shine*1.5)*3.2,2.));
  }
  c=vec4(k,1.);
}`;

export const canShelf = () => !!window.WebGL2RenderingContext;

export function shelf(K) {
  const book = K.what === 'books';
  const sizeOf = book ? bookSize : recordSize;
  let el = null, canvas, stage, gl, U, blank, aniso;
  let items = [], along = [0], pos = null, zoom = 0;
  let W = 0, HH = 0, H = 250, mid = 0, dpr = 1, printed = ''; // printed: de maten waarin de ruggen zijn opgedrukt
  const cam = { x: 0, y: 0 };
  const spines = new Map(), sides = new Map(); // sleutel van het boek of de plaat -> { tex, used, ... }
  const panel = () => document.getElementById(`p${K.panel}`);

  function check(allowed) {
    const want = allowed && K.list().length > 0;
    if (want && !el) show(); else if (!want && el) hide(); else if (el) wake();
  }
  function changed(w) { if (el && (w === K.what || w === 'all')) build(); }

  // ---------- Openen en sluiten ----------
  function show() {
    canvas = h('canvas', { 'aria-hidden': 'true' });
    stage = h('div', { class: 'stage' });
    el = h('div', { class: `cf kast ${K.what}`, style: `left:calc(var(--pw) * ${K.panel})`, role: 'region', 'aria-label': K.label }, stage, canvas);
    if (!K.quiet && mustAsk()) {
      const b = h('button', { class: 'glass movebtn', onclick: async () => {
        if (!await askMotion()) toast('Meebewegen staat uit. Je iPhone geeft er geen toestemming voor.');
        b.remove();
      } }, 'Laat meebewegen');
      el.append(b);
    }
    document.querySelector('.pano-inner').append(el);
    panel().classList.add('cf-on');
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); gl = null; spines.clear(); sides.clear(); });
    canvas.addEventListener('webglcontextrestored', () => { setup(); wake(); });
    setup();
    listen();
    startMotion();
    build();
    raf = requestAnimationFrame(frame);
  }
  function hide() {
    cancelAnimationFrame(raf);
    stopMotion();
    move = null; g = null; out = null; zoom = Math.round(zoom);
    removeEventListener('keydown', onKey);
    removeEventListener('resize', wake);
    const old = gl;
    gl = null;
    old?.getExtension('WEBGL_lose_context')?.loseContext(); // iOS staat maar een paar van deze vlakken tegelijk toe
    spines.clear(); sides.clear();
    el.remove(); el = null;
    panel().classList.remove('cf-on');
  }

  function build() {
    items = K.list().map((it) => {
      const s = sizeOf(it);
      return { it, ...s, key: [it.id, it.title, it.artist, it.year, it.coverBlobId || it.coverUrl, s.thick, s.high].join('|') };
    });
    const keys = new Set(items.map((i) => i.key));
    for (const map of [spines, sides]) for (const [k, e] of map) if (!keys.has(k)) { drop(e); map.delete(k); }
    move = null; g = null;
    if (out && !items.some((m) => m.it.id === out.id)) out = null;
    W = 0; // opnieuw meten
    wake();
  }
  function measure() {
    const w = el.clientWidth, hh = el.clientHeight, r = Math.min(devicePixelRatio || 1, 3);
    if (w === W && hh === HH && r === dpr) return;
    W = w; HH = hh; dpr = r;
    canvas.width = Math.round(w * r); canvas.height = Math.round(hh * r);
    H = Math.round(stage.clientHeight * 0.88);
    mid = hh / 2 - (stage.offsetTop + stage.clientHeight / 2);
    // Een kleine kast krijgt iets dikkere ruggen, zodat hij het scherm beter vult
    const total = items.reduce((n, i) => n + i.thick, 0), fat = clamp(W * 0.82 / total, 1, 1.6);
    along = [0];
    items.forEach((i, n) => { i.T = i.thick * fat; along.push(along[n] + i.T); });
    const look = [H, fat, dpr].join();
    if (look !== printed) { printed = look; for (const e of spines.values()) drop(e); spines.clear(); }
    pos = clamp(pos ?? items.length / 2, 0, items.length);
  }

  // ---------- Waar staat alles ----------
  // Een plek in de kast is een getal van 0 tot het aantal: 3,5 is het midden van de vierde rug.
  const gap = () => SPREAD * zoom;
  const place = (p) => { const i = clamp(Math.floor(p), 0, items.length - 1); return lerp(along[i], along[i + 1], p - i) + gap() * p; };
  function placeToPos(s) {
    let lo = 0, hi = items.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (along[m] + gap() * m <= s) lo = m; else hi = m - 1; }
    return lo + (s - along[lo] - gap() * lo) / (items[lo].T + gap());
  }
  const toScreen = (x, z) => ((x - cam.x) * FAR) / (FAR - z) + cam.x;
  const posAt = (x) => placeToPos(place(pos) + x);
  /** Zet plek p precies onder x op het scherm */
  function pin(p, x) { pos = placeToPos(place(p) - x); limit(); }
  /** In het overzicht blijft het scherm gevuld; ingezoomd kan ook de eerste en laatste in het midden staan. */
  function limit() {
    const all = along[items.length], view = Math.min(all, W * 0.96) / 2 * (1 - zoom);
    const lo = placeToPos(view), hi = placeToPos(place(items.length) - view);
    pos = lo < hi ? clamp(pos, lo, hi) : (lo + hi) / 2;
  }

  // ---------- Een boek pakken ----------
  let out = null; // { id, dir, t, from, at, back, opened }
  /** Haalt een boek of plaat uit de kast en opent daarna zijn pagina. Gaat die dicht, dan schuift hij weer terug. */
  function take(i) {
    const { it } = items[i];
    if (K.still || reduceMotion()) { K.open(it.id); return; }
    const x = along[i] + items[i].T / 2 + gap() * (i + 0.5) - place(pos);
    out = { id: it.id, dir: x > 0 ? 1 : -1, t: 0, from: 0, at: performance.now(), back: false, opened: false };
    wake();
  }
  function putBack() { if (out && !out.back) Object.assign(out, { back: true, from: out.t, at: performance.now() }); }
  function pull(now) {
    if (out.opened && !out.back) { if (!topLayer()) putBack(); return; }
    const p = clamp((now - out.at) / OUT.ms, 0, 1), soft = p * p * (3 - 2 * p);
    out.t = out.back ? out.from * (1 - soft) : soft;
    dirty = true;
    if (out.back) { if (p === 1) out = null; } else if (now - out.at >= OUT.open && !out.opened) { out.opened = true; K.open(out.id); }
  }

  /** De vlakken die je ziet: van elke doos de rug en de kant die naar je toe staat */
  function faces() {
    const list = [], here = place(pos), k = out ? items.findIndex((m) => m.it.id === out.id) : -1;
    for (let i = 0; i < items.length; i++) {
      const m = items[i], t = i === k ? out.t : 0;
      let x = along[i] + m.T / 2 + gap() * (i + 0.5) - here;
      if (k >= 0 && (i - k) * out.dir < 0) x -= out.dir * OUT.gap * (1 - zoom * 0.6) * out.t;
      if (Math.abs(x) > W * 0.68 + 60) continue; // van net buiten beeld zie je de hoes nog
      const z = OUT.z * t, a = lerp(TURN * zoom * Math.tanh(x / 60), out ? out.dir * OUT.turn : 0, t);
      const c = Math.cos(a), n = Math.sin(a), hh = H * m.high, y = -H / 2, D = H * m.deep * clamp(Math.max(zoom, t) * 5, 0, 1); // in het overzicht zie je alleen ruggen, ook boven een lager boek
      const L = [x - c * m.T / 2, z + n * m.T / 2], R = [x + c * m.T / 2, z - n * m.T / 2];
      const back = [-n * D, -c * D];
      const seen = (p, nx, nz) => (cam.x - p[0]) * nx + (FAR - p[1]) * nz > 0;
      if (seen(L, n, c)) list.push({ i, m, kind: book ? 1 : 0, a: L, b: R, y, hh });
      if (seen(R, c, -n)) list.push({ i, m, kind: 2, a: R, b: [R[0] + back[0], R[1] + back[1]], y, hh });
      else if (seen(L, -c, n)) list.push({ i, m, kind: 3, a: [L[0] + back[0], L[1] + back[1]], b: L, y, hh });
    }
    return list;
  }
  /** Welk boek of welke plaat ligt onder dit punt? */
  function hit(cx, cy) {
    const r = el.getBoundingClientRect(), x = cx - r.left - W / 2, y = HH / 2 - (cy - r.top) - mid;
    let best = -1, near = 0;
    for (const f of faces()) {
      const xa = toScreen(...f.a), xb = toScreen(...f.b);
      if (x < xa || x > xb) continue;
      const w = lerp(1 / (FAR - f.a[1]), 1 / (FAR - f.b[1]), (x - xa) / (xb - xa || 1));
      const at = (v) => (v - cam.y) * FAR * w + cam.y;
      if (w > near && y > at(f.y) && y < at(f.y + f.hh)) { near = w; best = f.i; }
    }
    return best;
  }

  // ---------- Tekenen ----------
  let raf = 0, dirty = true, move = null, lastNow = 0;
  const wake = () => { dirty = true; };
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(50, now - lastNow);
    lastNow = now;
    if (!gl || document.hidden) return;
    if (Math.abs(el.getBoundingClientRect().left) >= innerWidth) return; // een ander tabblad staat voor
    if (!W) measure();
    if (out) pull(now);
    if (move) { move(now, dt); dirty = true; }
    const k = 1 - Math.exp(-dt / 90), x = -tilt.yaw * 5.5, y = tilt.pitch * 2.2;
    if (Math.abs(x - cam.x) + Math.abs(y - cam.y) > 0.15) { cam.x += (x - cam.x) * k; cam.y += (y - cam.y) * k; dirty = true; }
    if (!dirty) return;
    dirty = false;
    measure();
    draw(now);
    K.seen?.({ zoom, pos });
  }
  function setup() {
    gl = canvas.getContext('webgl2', { antialias: true, alpha: true });
    if (!gl) return;
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(prog, s);
    }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) console.error('kast', gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    U = {};
    for (const n of ['o', 'u', 'v', 'cam', 'half_', 'mid', 'base', 'has', 'shine', 'kind']) U[n] = gl.getUniformLocation(prog, n);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const q = gl.getAttribLocation(prog, 'q');
    gl.enableVertexAttribArray(q);
    gl.vertexAttribPointer(q, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.DEPTH_TEST);
    aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    blank = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, blank);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }
  function draw(now) {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform4f(U.cam, cam.x, cam.y, FAR, 0);
    gl.uniform2f(U.half_, W / 2, HH / 2);
    gl.uniform1f(U.mid, mid);
    gl.uniform1f(U.shine, cam.x / 130);
    // Van het midden naar buiten: wat je het eerst ziet, krijgt ook het eerst zijn opdruk
    const list = faces().sort((a, b) => Math.abs(a.i + 0.5 - pos) - Math.abs(b.i + 0.5 - pos));
    const until = performance.now() + 7;
    for (const f of list) {
      const side = f.kind > 1, colors = look(f.m);
      let e = (side ? sides : spines).get(f.m.key);
      if (!e && !side) {
        if (performance.now() < until) { e = { tex: texture(paintSpine(f.m, colors)), at: 0 }; spines.set(f.m.key, e); } else dirty = true;
      }
      if (!e && side) loadSide(f.m);
      if (e) e.used = now;
      const has = e?.tex ? clamp((now - e.at) / 220, 0, 1) : 0;
      if (e?.tex && has < 1) dirty = true;
      gl.bindTexture(gl.TEXTURE_2D, e?.tex || blank);
      gl.uniform3f(U.o, f.a[0], f.y, f.a[1]);
      gl.uniform3f(U.u, f.b[0] - f.a[0], 0, f.b[1] - f.a[1]);
      gl.uniform3f(U.v, 0, f.hh, 0);
      gl.uniform3f(U.base, ...rgb(colors.bg));
      gl.uniform1f(U.has, has);
      gl.uniform1i(U.kind, f.kind);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    trim(sides, KEEP_SIDES, now); trim(spines, KEEP_SPINES, now);
  }

  // ---------- Opdruk ----------
  function texture(source) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return tex;
  }
  function drop(e) { if (e.tex && gl) gl.deleteTexture(e.tex); }
  /** Bewaart alleen wat je het laatst zag, anders loopt het geheugen vol */
  function trim(map, max, now) {
    if (map.size <= max) return;
    const old = [...map].filter(([, e]) => e.used !== now && !e.busy).sort((a, b) => a[1].used - b[1].used);
    for (const [k, e] of old.slice(0, map.size - max)) { drop(e); map.delete(k); }
  }
  /** Kleuren van de rug: die van de hoes, of een vaste kleur uit de app zolang die er niet is */
  function look(m) {
    if (m.colors) return m.colors;
    if (K.colors) return (m.colors = K.colors(m.it));
    const known = knownColors(m.it);
    if (known) return (m.colors = known);
    if (!m.asked) {
      m.asked = true;
      colorOf(m.it).then((p) => {
        if (!p) return;
        m.colors = p;
        const e = spines.get(m.key);
        if (e) { drop(e); spines.delete(m.key); }
        wake();
      });
    }
    const [bg, fg] = PLAIN[Math.floor(chance(m.it.title) * PLAIN.length)];
    return (m.plain ||= { bg, fg });
  }
  function paintSpine(m, { bg, fg }) {
    const c = document.createElement('canvas'), g2 = c.getContext('2d'), long = H * m.high, T = m.T;
    c.width = Math.max(1, Math.round(T * dpr)); c.height = Math.round(long * dpr);
    g2.scale(c.width / T, c.height / long);
    g2.fillStyle = bg; g2.fillRect(0, 0, T, long);
    g2.fillStyle = fg;
    if (book) { g2.globalAlpha = 0.55; g2.fillRect(0, 9, T, 1.2); g2.fillRect(0, long - 10.2, T, 1.2); g2.globalAlpha = 1; }
    g2.translate(T / 2, 0); g2.rotate(Math.PI / 2); // van boven naar beneden, zoals op een echte rug
    g2.textBaseline = 'middle';
    const size = Math.min(book ? 12 : 10, T * 0.66), edge = book ? 17 : 8;
    const [first, second] = book ? [m.it.title, ''] : [m.it.artist, m.it.title];
    const end = String((book ? m.it.artist : m.it.year) || '');
    let room = long - edge * 2;
    if (end) {
      g2.font = `400 ${size * 0.8}px ${FONT}`; g2.globalAlpha = 0.75; g2.textAlign = 'right';
      const t = cut(g2, end, room * 0.38);
      g2.fillText(t, long - edge, 0.5);
      room -= g2.measureText(t).width + 10;
      g2.globalAlpha = 1;
    }
    g2.font = `600 ${size}px ${FONT}`; g2.textAlign = 'left';
    g2.fillText(cut(g2, [first, second].filter(Boolean).join(' · '), room), edge, 0.5);
    return c;
  }
  function cut(g2, text, room) {
    if (g2.measureText(text).width <= room) return text;
    let n = text.length;
    while (n > 1 && g2.measureText(`${text.slice(0, n).trimEnd()}…`).width > room) n--;
    return `${text.slice(0, n).trimEnd()}…`;
  }
  let busy = 0;
  async function loadSide(m) {
    if (busy >= 3) { dirty = true; return; }
    const e = { tex: null, at: 0, used: performance.now(), busy: true }, mine = gl;
    sides.set(m.key, e);
    busy++;
    const c = document.createElement('canvas');
    [c.width, c.height] = SIDE;
    const g2 = c.getContext('2d');
    try {
      const src = m.it.coverBlobId ? await blobURL(m.it.coverBlobId, 720) : m.it.coverUrl;
      if (!src) throw new Error('geen hoes');
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = src;
      await img.decode();
      g2.imageSmoothingQuality = 'high';
      g2.drawImage(img, 0, 0, c.width, c.height);
    } catch { paintPlain(g2, m); }
    busy--;
    e.busy = false;
    if (gl !== mine || !gl || sides.get(m.key) !== e) return;
    try { e.tex = texture(c); } catch { paintPlain(g2, m); e.tex = texture(c); }
    e.at = performance.now();
    wake();
  }
  /** Geen hoes: de kleur van de rug met titel en naam */
  function paintPlain(g2, m) {
    const { bg, fg } = look(m), [w, hh] = SIDE, wide = 300 * m.deep / m.high;
    g2.save(); g2.scale(w / wide, hh / 300);
    g2.fillStyle = bg; g2.fillRect(0, 0, wide, 300);
    g2.fillStyle = fg; g2.textBaseline = 'top';
    g2.font = `700 24px ${FONT}`; g2.fillText(cut(g2, m.it.title || '', wide - 40), 20, 22);
    g2.font = `400 16px ${FONT}`; g2.fillText(cut(g2, m.it.artist || '', wide - 40), 20, 56);
    g2.restore();
  }

  // ---------- Bediening ----------
  let g = null; // wat je vingers nu doen
  const middle = () => el.getBoundingClientRect().left + W / 2;
  function grab(touches) {
    const [a, b] = touches, x = (b ? (a.clientX + b.clientX) / 2 : a.clientX) - middle();
    return { n: b ? 2 : 1, x, at: posAt(x), zoom, span: b ? Math.max(30, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)) : 0 };
  }
  function to(target, ms = 480) { // naar { pos, zoom } schuiven
    const p0 = pos, z0 = zoom, t0 = performance.now(), p1 = target.pos ?? pos, z1 = target.zoom ?? zoom;
    const at = (t) => { pos = lerp(p0, p1, t); zoom = lerp(z0, z1, t); limit(); wake(); };
    if (reduceMotion()) { move = null; at(1); return; }
    move = (now) => { const t = clamp((now - t0) / ms, 0, 1); at(ease(t)); if (t === 1) move = null; };
  }
  function fling(v) { // v in punten per ms
    if (reduceMotion() || Math.abs(v) < 0.05) return;
    move = (now, dt) => {
      const old = pos;
      pos = placeToPos(place(pos) - v * dt); limit();
      v *= Math.exp(-dt / 420);
      if (Math.abs(v) < 0.02 || (old === pos && dt > 0)) move = null;
    };
  }
  function zoomBy(d, x) { const p = posAt(x); zoom = clamp(zoom + d, 0, 1); pin(p, x); wake(); }
  function settle() { if (zoom > 0 && zoom < 0.12) to({ zoom: 0 }, 260); else if (zoom < 1 && zoom > 0.88) to({ zoom: 1 }, 260); }
  function tap(x, y) {
    const i = hit(x, y);
    if (i < 0) return;
    if (!out) take(i);
  }

  function listen() {
    let start = null, moved = false, v = 0, lastX = 0, lastT = 0, touched = -1e4;
    const onButton = (e) => !!e.target.closest?.('button');
    el.addEventListener('touchstart', (e) => {
      if (onButton(e) || !W) return;
      const still = !move;
      move = null;
      const p = e.touches[0];
      if (e.touches.length === 1) {
        start = { x: p.clientX, y: p.clientY, still }; moved = false;
        const i = hit(p.clientX, p.clientY);
        if (i >= 0 && !sides.has(items[i].key)) loadSide(items[i]); // vast klaarzetten voor als je hem pakt
      } else moved = true;
      g = grab(e.touches); v = 0; lastX = p.clientX; lastT = performance.now();
    }, { passive: true });
    el.addEventListener('touchmove', (e) => {
      if (!g) return;
      const p = e.touches[0];
      if (!moved && Math.hypot(p.clientX - start.x, p.clientY - start.y) <= 10) return; // een tik met een trillende vinger blijft een tik
      if (out && !out.opened) putBack(); // toch vegen: hij gaat terug de kast in
      if (!moved) { moved = true; g = grab(e.touches); }
      if (e.cancelable) e.preventDefault(); // de panelen blijven staan
      if (Math.min(2, e.touches.length) !== g.n) g = grab(e.touches);
      const f = grab(e.touches);
      if (g.n === 2) zoom = clamp(g.zoom + Math.log2(f.span / g.span) * 0.85, 0, 1);
      else {
        const now = performance.now(), dt = Math.max(1, now - lastT);
        v = lerp(v, (p.clientX - lastX) / dt, Math.min(1, dt / 40)); lastX = p.clientX; lastT = now;
      }
      pin(g.at, f.x);
      wake();
    }, { passive: false });
    const end = (e) => {
      if (!g) return;
      touched = performance.now();
      if (e.touches.length) { g = grab(e.touches); v = 0; lastX = e.touches[0].clientX; lastT = touched; return; }
      const pinched = g.n === 2;
      g = null;
      resumeMotion().then((on) => { if (on) el?.querySelector('.movebtn')?.remove(); });
      if (e.type === 'touchcancel') { settle(); return; }
      if (!moved) {
        // Zonder preventDefault volgt er nog een click, en die sluit het net geopende venster meteen weer
        if (e.cancelable) e.preventDefault();
        if (start.still) tap(start.x, start.y); // anders zette deze vinger alleen de kast stil
        return;
      }
      if (!pinched && touched - lastT < 80) fling(v);
      if (!move) settle();
    };
    el.addEventListener('touchend', end, { passive: false });
    el.addEventListener('touchcancel', end);
    // Muis en trackpad: twee vingers opzij schuift, knijpen zoomt
    let wheelEnd;
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (!W) return;
      move = null;
      const unit = e.deltaMode ? 16 : 1;
      if (e.ctrlKey) zoomBy(-e.deltaY * unit * 0.012, e.clientX - middle());
      else { pos = placeToPos(place(pos) + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * unit); limit(); wake(); }
      clearTimeout(wheelEnd);
      wheelEnd = setTimeout(() => { if (el) settle(); }, 160);
    }, { passive: false });
    // Safari op de Mac meldt knijpen op zijn eigen manier. Op de iPhone doen de vingers hierboven dat al.
    let scale = 1;
    el.addEventListener('gesturestart', (e) => { e.preventDefault(); scale = 1; });
    el.addEventListener('gesturechange', (e) => {
      e.preventDefault();
      if (g || !W) return;
      zoomBy(Math.log2(e.scale / scale) * 0.85, e.clientX - middle()); scale = e.scale;
    });
    el.addEventListener('gestureend', (e) => { e.preventDefault(); if (!g) settle(); });
    // Zonder bewegingssensor kijkt de kast mee met de muis
    el.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || e.buttons || reduceMotion()) return;
      tilt.yaw = -(e.clientX - middle()) / W * 26; tilt.pitch = (0.5 - e.clientY / innerHeight) * 14;
    });
    el.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') tilt.yaw = tilt.pitch = 0; });
    el.addEventListener('click', (e) => { if (!onButton(e) && performance.now() - touched > 500) tap(e.clientX, e.clientY); });
    holdable(el, (e) => {
      if (onButton(e) || g?.n === 2) return;
      const i = hit(e.clientX, e.clientY);
      if (i < 0) return;
      g = null; move = null; // het loslaten opent niets meer
      K.hold(items[i].it);
    });
    addEventListener('keydown', onKey);
    addEventListener('resize', wake);
  }
  function onKey(e) {
    if (!el || !W || topLayer() || Math.abs(el.getBoundingClientRect().left) > 1) return;
    const i = clamp(Math.floor(pos), 0, items.length - 1);
    if (e.key === 'ArrowRight') to({ pos: Math.min(items.length, i + 1) + 0.5 }, 260);
    if (e.key === 'ArrowLeft') to({ pos: Math.max(0, i - 1) + 0.5 }, 260);
    if (e.key === '+' || e.key === '=') to({ zoom: 1 });
    if (e.key === '-') to({ zoom: 0 });
    if (e.key === 'Enter' && !out) take(i);
  }

  return { check, changed };
}
