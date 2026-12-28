// Lijnen en pijltjes voor de uitleg (js/tour.js en js/guide.js)
import { svg, reduceMotion } from './util.js';

export const LINE = 'fill="none" stroke="#1D1D1F" stroke-linecap="round" stroke-linejoin="round"';
export const GOLD = 'fill="none" stroke="#C8901A" stroke-linecap="round" stroke-linejoin="round"';
// Pijltjes staan op vaste afstand van de knop; pathLength 1 laat ze zichzelf tekenen (app.css)
export const arrow = (line, head) => `<path class="shaft" pathLength="1" d="${line}"/><path class="head" d="${head}"/>`;
export const arrows = (inner) => svg(`<svg class="arrows" width="390" height="240" viewBox="0 0 390 240" ${GOLD} stroke-width="3" aria-hidden="true">${inner}</svg>`);
/** Tik je ergens anders, dan veert de aanwijzing even op: eerst dit. */
export const nudge = (el) => { if (el && !reduceMotion()) el.animate([{ scale: 1 }, { scale: 1.07 }, { scale: 1 }], { duration: 320, easing: 'ease-in-out' }); };
