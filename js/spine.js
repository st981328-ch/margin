// How a book looks on the shelf: cloth colour, thickness, lean and lettering.
// Everything derives from the book itself, so every device shows the same shelf.
const CLOTH = [
  ['#db8bbb', '#8f2f6c'], ['#1d7a36', '#ffffff'], ['#b8b4a7', '#191919'], ['#aed6f6', '#1a62bd'],
  ['#33383a', '#f2f2f2'], ['#f8c32e', '#7d5200'], ['#e22a33', '#ffffff'], ['#1e2152', '#c3ccff'],
  ['#27499c', '#e3eaff'], ['#ee7a32', '#4a1a00'], ['#74452f', '#f3dfd2'],
];
const SMALL = 0.03;
const LEAN = [0, 1.6, 0, -1.8, 0, 2.4, 0, -1.2];
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const vividness = (c) => (Math.max(...c) - Math.min(...c)) / 255;
const CLOTH_RGB = CLOTH.map(([c]) => rgb(c));
const ranked = new Map();

const seed = (id) => [...id].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0, 7);

// Cloth colours ordered by how much of the cover they resemble; vivid areas count more.
async function rank(meta) {
  if (ranked.has(meta.id)) return ranked.get(meta.id);
  const score = CLOTH.map((_, i) => (i === seed(meta.id) % CLOTH.length ? 1 : 0));
  try {
    // Not an <img>: Safari can report one as decoded and still draw it blank.
    const img = await createImageBitmap(await (await fetch(meta.cover)).blob());
    const canvas = Object.assign(document.createElement('canvas'), { width: 32, height: 44 });
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, 32, 44);
    const { data } = ctx.getImageData(0, 0, 32, 44);
    for (let i = 0; i < data.length; i += 4) {
      const px = [data[i], data[i + 1], data[i + 2]];
      const vivid = vividness(px);
      const weight = 0.02 + vivid ** 2 * 4;
      const gaps = CLOTH_RGB.map((c) => 2 * (c[0] - px[0]) ** 2 + 4 * (c[1] - px[1]) ** 2 + 3 * (c[2] - px[2]) ** 2
        + 6e5 * (vividness(c) - vivid) ** 2);
      score[gaps.indexOf(Math.min(...gaps))] += weight;
      // Runners-up are scored by closeness so that small decoding differences never reorder them.
      gaps.forEach((gap, k) => { score[k] += weight * 0.4 * Math.exp(-gap / 60000); });
    }
  } catch (err) {
    console.warn('cover colour unavailable', meta.id, err);
  }
  const order = score.map((s, i) => [s, i]).sort((a, b) => b[0] - a[0]).map(([, i]) => i);
  ranked.set(meta.id, order);
  return order;
}

// Length in ems when set vertically: CJK is square, Latin runs sideways.
const ems = (text) => [...text].reduce((n, c) => n + (c > '\u2e7f' ? 1 : c === ' ' ? 0.3 : 0.56), 0);

// The title fills what the author leaves free. Short titles may be set large and spread out.
function lettering(meta, n, thick, tall) {
  const [head] = meta.title.split(/[：:｜|（(]| [-–—] /);
  const name = head.trim() || meta.title;
  const long = ems(name);
  const loud = long <= 6 && n % 2 === 0;
  const credit = meta.author ? ems(meta.author) * SMALL : 0;
  const author = credit && credit < tall * 0.36 && !loud ? meta.author : '';
  const room = tall - 0.08 - (author ? credit + 0.05 : 0);
  const size = Math.max(0.028, Math.min(thick * (loud ? 0.86 : 0.44), loud ? 0.2 : 0.06, room / long));
  const track = loud ? Math.min(0.55, (room / size - long) / [...name].length) : 0;
  return { name, author, loud, size, track: Math.max(0, track), set: ['top', 'end', 'middle'][(n >>> 3) % 3] };
}

// Lengths are fractions of the shelf height.
export async function dress(books) {
  const out = [];
  for (const { meta } of books) {
    const n = seed(meta.id);
    const order = await rank(meta);
    const beside = out.at(-1)?.cloth;
    const cloth = order.find((c) => c !== beside);
    const thick = 0.085 + Math.min(meta.pages, 800) / 800 * 0.12;
    const tall = 0.82 + (n >>> 5) % 7 * 0.027;
    out.push({
      cloth, thick, tall, bg: CLOTH[cloth][0], ink: CLOTH[cloth][1],
      lean: LEAN[(n >>> 9) % LEAN.length], ...lettering(meta, n, thick, tall),
    });
  }
  return out;
}
