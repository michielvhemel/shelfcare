// Lijnen en pijltjes voor de uitleg (js/tour.js en js/guide.js)
import { svg } from './util.js';

export const LINE = 'fill="none" stroke="#1D1D1F" stroke-linecap="round" stroke-linejoin="round"';
export const GOLD = 'fill="none" stroke="#C8901A" stroke-linecap="round" stroke-linejoin="round"';
// Pijltjes staan op vaste afstand van de knop; pathLength 1 laat ze zichzelf tekenen (app.css)
export const arrow = (line, head) => `<path class="shaft" pathLength="1" d="${line}"/><path class="head" d="${head}"/>`;
export const arrows = (inner) => svg(`<svg class="arrows" width="390" height="240" viewBox="0 0 390 240" ${GOLD} stroke-width="3" aria-hidden="true">${inner}</svg>`);
