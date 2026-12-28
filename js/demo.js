// Voorbeeldboeken en -platen voor de uitleg (js/tour.js): de klassiekers en platen uit het openingsscherm, met onze eigen
// omslagen. Ze bestaan alleen in het geheugen en komen nooit in de opslag, en dus ook niet in een backup.
import { drawBook, drawSleeve, bookInfo, sleeveInfo, BOOK_COUNT, SLEEVE_COUNT } from './openingart.js';

export const demo = { books: [], albums: [] };

function picture(w, h, scale, draw) {
  const c = document.createElement('canvas');
  c.width = w * scale; c.height = h * scale;
  const g = c.getContext('2d');
  g.scale(scale, scale); draw(g);
  return c.toDataURL('image/jpeg', 0.92); // niet toBlob: die wacht op rust, en die is er tijdens het openingsscherm niet
}
/** Tekent alles, met steeds even lucht ertussen zodat het openingsscherm soepel blijft. */
export async function prepareDemo() {
  const make = async (n, info, kind, paint) => {
    const list = [];
    for (let i = 0; i < n; i++) {
      list.push({ id: `voorbeeld-${kind}-${i}`, ...info(i), coverUrl: paint(i) });
      await new Promise((r) => setTimeout(r));
    }
    return list;
  };
  const books = await make(BOOK_COUNT, bookInfo, 'boek', (i) => picture(52, 76, 6, (g) => drawBook(g, i)));
  demo.books = books.map((b) => ({ ...b, ratio: 0.684 }));
  demo.albums = await make(SLEEVE_COUNT, sleeveInfo, 'plaat', (i) => picture(111, 111, 3, (g) => drawSleeve(g, i)));
}
export function dropDemo() { demo.books = []; demo.albums = []; }
