// De uitleg zolang er nog geen boek en geen plaat in de kast staat, over een kast vol voorbeelden heen:
//   swipe   opzij vegen door de tabbladen
//   turn    draai je telefoon een kwartslag
//   zoom    (liggend, in de kast) met twee vingers inzoomen naar 3D
//   scroll  (liggend) opzij vegen langs je boeken
//   back    houd hem weer rechtop
// Elke stap wacht op het gebaar zelf; tikken doet niets. Lukt het niet (rotatievergrendeling, een computer), dan komt na
// een paar tellen 'Overslaan' in beeld, zodat niemand vastzit.
// Daarna volgt bij Boeken en bij Albums de uitleg over de plusknop (js/guide.js), met de voorbeelden nog op de achtergrond.
import { h, svg } from './util.js';
import { state, setSettings } from './store.js';
import { canShelf } from './shelf.js';
import { arrow, arrows, nudge, GOLD, LINE } from './arrows.js';
import { demo, prepareDemo } from './demo.js';

const LOW = matchMedia('(orientation: landscape) and (max-height: 600px)'); // zelfde grens als de kast (js/coverflow.js)
const ROOMY = matchMedia('(min-width: 600px) and (min-height: 601px)'); // tablet of computer: daar is geen liggende kast

let swiped = false, shelved = false; // welke stappen al gedaan zijn, ook als je tussendoor draait
let step = null, veil = null, hooks = null, off = null, timer = 0;
let at = 0, from = null; // plek in de kast, nu en aan het begin van 'scroll'

export const tourSeen = () => state.settings.tourSeen >= 1;
/** Loopt de uitleg? Dan tonen Boeken, Albums en de kast de voorbeelden. */
export const touring = () => step !== null;
const wanted = () => !tourSeen() && !state.books.length && !state.albums.length;
// Ook daarna nog, zolang de uitleg over een plusknop bij een leeg tabblad staat: daar liggen de voorbeelden achter
const lessonDue = () => tourSeen() && ((!state.books.length && !(state.settings.bookGuideSeen >= 1)) || (!state.albums.length && !(state.settings.guideSeen >= 2)));
export const prepareTour = () => (wanted() || lessonDue() ? prepareDemo() : null);

// ---------- De schermen ----------
const TILT = `<rect x="29" y="7" width="62" height="106" rx="12" fill="#fff" stroke="#1D1D1F" stroke-width="2.200"/><path d="M55 14.500h10" ${LINE} stroke-width="2.200"/>`
  + [['#5B4A87', 38, 0], ['#C8892A', 49, 5], ['#1F5C56', 60, 2], ['#F2B8C6', 71, 7]].map(([c, x, d]) => `<rect x="${x}" y="${34 + d}" width="10" height="${58 - d}" rx="1.500" fill="${c}"/>`).join('')
  + `<path d="M35 93h50" ${LINE} stroke-width="2.200"/>`;
const turning = (cls, line, head) => h('div', { class: `turning ${cls}` },
  svg(`<svg class="phone" width="120" height="120" viewBox="0 0 120 120" aria-hidden="true">${TILT}</svg>`),
  svg(`<svg class="arrows" width="200" height="140" viewBox="0 0 200 140" ${GOLD} stroke-width="3" aria-hidden="true">${arrow(line, head)}</svg>`));
const note = (a, b) => h('p', { class: 'gnote' }, a, h('br'), b);
const sub = (...lines) => h('p', { class: 'gsub' }, ...lines.flatMap((l, i) => (i ? [h('br'), l] : [l])));
const skip = (next) => h('button', { class: 'tourskip', onclick: next }, 'Overslaan'); // komt pas na een paar tellen (app.css)
const tips = (y) => `<circle cx="180" cy="${y}" r="9" fill="#FDF7E9"/><circle cx="210" cy="${y}" r="9" fill="#FDF7E9"/>`; // twee vingertoppen

const SCREENS = {
  swipe: () => [h('div', { class: 'glow' },
    arrows(arrow('M176 126C146 156 98 154 54 122', 'M62 144L53 121.500L77 124') + arrow('M214 126C244 156 292 154 336 122', 'M328 144L337 121.500L313 124')),
    note('Veeg opzij', 'om door ShelfCare te bladeren')), skip(afterSwipe)],
  turn: () => [turning('', 'M50 24C28 40 22 66 32 92', 'M43 76L32 93L17 80'),
    note('Houd je telefoon dwars', 'en je ziet je hele kast'),
    sub('Draait het scherm niet mee? Zet dan de', 'rotatievergrendeling van je iPhone uit.'), skip(finish)],
  zoom: () => [h('div', { class: 'glow' },
    arrows(tips(100) + arrow('M160 100C132 112 104 110 78 92', 'M84 113L77 91.500L100 95') + arrow('M230 100C258 112 286 110 312 92', 'M306 113L313 91.500L290 95')),
    note('Zoom in met twee vingers', 'en je boeken komen los in 3D')), skip(toBack)],
  scroll: () => [h('div', { class: 'glow' },
    arrows(arrow('M126 90C162 116 218 114 264 88', 'M257 110L265 87.500L241 91')),
    note('Veeg opzij', 'om langs je boeken te lopen')), skip(toBack)],
  back: () => [turning('up', 'M150 24C172 40 178 66 168 92', 'M157 76L168 93L183 80'),
    note('Houd je telefoon weer rechtop', 'en zet er zelf een boek in'), skip(finish)],
};

function show(next) {
  clearTimeout(timer);
  step = next; from = null;
  const old = veil;
  if (old) { old.classList.add('done'); setTimeout(() => old.remove(), 200); }
  veil = next && h('div', { class: `swipehint tour ${next}` }, ...SCREENS[next]());
  if (veil) hooks.root.append(veil);
}

// ---------- Het verloop ----------
/** hooks: root, pano, home(smooth) naar het eerste tabblad, draw() tekent alle tabbladen opnieuw. */
export function startTour(h2) {
  if (!wanted() || touring()) return;
  hooks = h2;
  if (LOW.matches) { // begint rechtop; tot die tijd werkt alles gewoon
    LOW.addEventListener('change', () => { startTour(h2); hooks.draw(); }, { once: true });
    return;
  }
  const { root, pano } = hooks;
  off = new AbortController();
  const signal = off.signal;
  root.classList.add('intro');
  swiped = shelved = false;
  show('swipe');
  // Een tik opent niets en slaat niets over. Alleen de voorbeeldkast mag je bedienen, want daar zoom en veeg je zelf.
  const guard = (fn) => (e) => { if (!e.target.closest('.kast, .tourskip')) { e.stopPropagation(); fn?.(e); } };
  root.addEventListener('pointerdown', guard(), { capture: true, signal });
  root.addEventListener('click', guard((e) => {
    e.preventDefault();
    remind();
  }), { capture: true, signal });
  // Zelf vegen telt ook: even laten uitrollen, dan verder
  pano.addEventListener('scroll', () => {
    if (step !== 'swipe' || LOW.matches) return;
    veil.classList.toggle('busy', pano.scrollLeft > 24);
    if (pano.scrollLeft < pano.clientWidth / 2) return; // pas bij Albums is de stap gedaan
    clearTimeout(timer);
    timer = setTimeout(afterSwipe, 600);
  }, { passive: true, signal });
  LOW.addEventListener('change', turned, { signal });
  addEventListener('resize', turned, { signal }); // iOS meldt een draai niet altijd
}
const remind = () => nudge(veil.querySelector('.glow, .turning'));
function toBack() { shelved = true; show('back'); }
function afterSwipe() {
  swiped = true;
  if (shelved || ROOMY.matches || !canShelf()) { finish(); return; }
  show('turn');
  hooks.home(true);
}
function turned() {
  if (LOW.matches && (step === 'swipe' || step === 'turn')) {
    if (!canShelf()) { finish(); return; }
    show('zoom');
    requestAnimationFrame(() => hooks.home());
  } else if (!LOW.matches && ['zoom', 'scroll', 'back'].includes(step)) {
    // Te vroeg teruggedraaid of het vegen overgeslagen: dan komt die stap alsnog
    if (!shelved) show(swiped ? 'turn' : 'swipe'); else if (!swiped) show('swipe'); else finish();
  }
}
const ENOUGH = 0.25; // een kwart van de weg: een duidelijke beweging met twee vingers, helemaal inzoomen hoeft niet
let near = 0; // hoe ver ingezoomd bij het vorige beeld
/** Meldt de voorbeeldkast bij elk beeld: hoe ver ingezoomd en op welke plek. */
function seen({ zoom, pos }) {
  at = pos;
  const zooming = Math.abs(zoom - near) > 0.004;
  near = zoom;
  if (step === 'zoom') {
    const enough = zoom > ENOUGH;
    veil.classList.toggle('busy', enough);
    if (!enough || zooming) { clearTimeout(timer); timer = 0; } // pas verder als je klaar bent met zoomen
    if (enough) timer ||= setTimeout(() => { timer = 0; show('scroll'); }, 600);
  } else if (step === 'scroll') {
    if (zoom < 0.15) { show('zoom'); return; } // weer uitgezoomd past alles in beeld en valt er niets te vegen
    if (zooming) from = null; // schuift de kast door het zoomen, dan telt dat niet als vegen
    from ??= at;
    if (Math.abs(at - from) < 1.2) return;
    veil.classList.add('busy');
    clearTimeout(timer);
    timer = setTimeout(toBack, 700); // pas als de kast stilligt
  }
}
function finish() {
  off.abort();
  show(null);
  hooks.root.classList.remove('intro');
  setSettings({ tourSeen: 1, guideSeen: 0, bookGuideSeen: 0, guideTried: 0, bookGuideTried: 0 }).catch(console.error);
  hooks.home();
  hooks.draw();
}

/** De kast van de uitleg; hij staat naast de gewone kasten in js/coverflow.js. */
export const demoShelf = {
  panel: 0, label: 'Voorbeeldkast met boeken', what: 'books', list: () => demo.books,
  colors: (b) => b.colors, quiet: true, still: true, seen,
  open: () => remind(), hold: () => {}, // hier pak je nog geen boek
};
