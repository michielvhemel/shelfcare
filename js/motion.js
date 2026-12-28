// Meebewegen met de telefoon: hoe ver is hij net gedraaid, in graden rond de staande (yaw) en liggende (pitch) as
// van het scherm. Hou je hem stil, dan loopt dat vanzelf terug naar 0. Zo maakt het niet uit hoe je hem vasthoudt.
import { clamp, reduceMotion } from './util.js';

const KEY = 'shelfcare-meebewegen'; // eerder toestemming gegeven: dan vragen we het bij de eerste aanraking stil opnieuw
const BACK = 2200;  // ms waarin de uitslag terugloopt
const MAX = 24;     // graden
const M = window.DeviceMotionEvent;

export const tilt = { yaw: 0, pitch: 0 };
let on = false, users = 0, last = 0;

const remembered = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
const remember = (v) => { try { if (v) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch {} };
/** Moet er eerst toestemming komen? Alleen iOS vraagt daarom, en alleen na een tik. */
export const mustAsk = () => !!M?.requestPermission && !on && !reduceMotion();

/** Vraagt toestemming; aanroepen vanuit een tik. Geeft true als de telefoon mee mag bewegen. */
export async function askMotion() {
  if (on || !M || reduceMotion()) return on;
  on = M.requestPermission ? await M.requestPermission().catch(() => '') === 'granted' : true;
  if (M.requestPermission) remember(on);
  if (on && users) listen();
  return on;
}
/** Bij elke aanraking: is er eerder toestemming gegeven, dan geldt die weer zonder dat je ernaar hoeft te zoeken. */
export const resumeMotion = () => (mustAsk() && remembered() ? askMotion() : Promise.resolve(on));

export function startMotion() {
  users++;
  if (on) listen(); else if (M && !M.requestPermission) askMotion();
}
export function stopMotion() {
  users = Math.max(0, users - 1);
  if (!users) { removeEventListener('devicemotion', moved); tilt.yaw = tilt.pitch = 0; }
}
function listen() { last = 0; addEventListener('devicemotion', moved); }

function moved(e) {
  const r = e.rotationRate, now = performance.now(), dt = last ? Math.min(100, now - last) : 0;
  last = now;
  if (!r || r.alpha == null) return;
  // rotationRate: alpha rond de x-as van het toestel, beta rond de y-as. Draai die mee met het scherm.
  const a = (screen.orientation?.angle ?? window.orientation ?? 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const pitch = r.alpha * c - r.beta * s, yaw = r.alpha * s + r.beta * c, keep = Math.exp(-dt / BACK);
  tilt.yaw = clamp(tilt.yaw * keep + yaw * dt / 1000, -MAX, MAX);
  tilt.pitch = clamp(tilt.pitch * keep + pitch * dt / 1000, -MAX, MAX);
}
