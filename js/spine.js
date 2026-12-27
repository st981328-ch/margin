// How a book looks on the shelf. A photographed spine is used when there is one;
// otherwise a spine is bound from the cover: its colours, a strip of its artwork.
const SMALL = 0.03;
const LEAN = [0, 1.6, 0, -1.8, 0, 2.2, 0, -1.2];
const bindings = new Map();

const seed = (id) => [...id].reduce((n, c) => (Math.imul(n, 31) + c.charCodeAt(0)) >>> 0, 7);
const css = (c) => `rgb(${c.map(Math.round).join(' ')})`;
const vividness = (c) => (Math.max(...c) - Math.min(...c)) / 255;
const luminance = (c) => c.map((v) => ((v / 255 + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

// Main colours of the cover. The fold side counts more, as the spine continues it.
async function palette(meta) {
  // Not an <img>: Safari can report one as decoded and still draw it blank.
  const img = await createImageBitmap(await (await fetch(meta.cover)).blob());
  const [w, h] = [40, 56];
  const ctx = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  const groups = [];
  const fold = meta.rtl ? (x) => x > w * 0.8 : (x) => x < w * 0.2;
  for (let i = 0; i < data.length; i += 4) {
    const px = [data[i], data[i + 1], data[i + 2]];
    const weight = fold(i / 4 % w) ? 2.5 : 1;
    let group = groups.find((g) => Math.hypot(...g.c.map((v, k) => v - px[k])) < 46);
    if (!group) groups.push(group = { c: px, n: 0 });
    group.n += weight;
    group.c = group.c.map((v, k) => v + (px[k] - v) * weight / group.n);
  }
  const all = groups.reduce((s, g) => s + g.n, 0);
  return groups.map((g) => ({ c: g.c, share: g.n / all }));
}

async function binding(meta) {
  if (bindings.has(meta.id)) return bindings.get(meta.id);
  try {
    const colours = await palette(meta);
    const best = (list, score) => list.reduce((a, b) => (score(b) > score(a) ? b : a));
    const cloth = best(colours, ({ c, share }) => share * (0.45 + vividness(c))).c;
    const inks = colours.filter(({ c, share }) => share > 0.004 && contrast(c, cloth) >= 4.5);
    const ink = inks.length
      ? best(inks, ({ c, share }) => (0.4 + vividness(c)) * Math.min(1, share * 25)).c
      : luminance(cloth) > 0.2 ? [20, 20, 20] : [250, 250, 250];
    const look = { cloth: css(cloth), ink: css(ink) };
    bindings.set(meta.id, look);
    return look;
  } catch (err) {
    console.warn('cover colours unavailable', meta.id, err);
    return { cloth: '#3a3c3e', ink: '#f2f2f2' };
  }
}

// Length in ems when set vertically: CJK is square, Latin runs sideways.
const ems = (text) => [...text].reduce((n, c) => n + (c > '\u2e7f' ? 1.06 : c === ' ' ? 0.3 : 0.58), 0);

function lettering(meta, thick, room) {
  const [head] = meta.title.split(/[：:｜|（(]| [-–—] /);
  const name = head.trim() || meta.title;
  const credit = meta.author ? ems(meta.author) * SMALL : 0;
  const author = credit && credit < room * 0.45 ? meta.author : '';
  const free = room - 0.09 - (author ? credit + 0.05 : 0);
  return { name, author, size: Math.max(0.026, Math.min(thick * 0.5, 0.062, free / ems(name))) };
}

// Lengths are fractions of the shelf height.
export async function dress(books) {
  return Promise.all(books.map(async ({ meta }) => {
    const n = seed(meta.id);
    const lean = LEAN[(n >>> 9) % LEAN.length];
    if (meta.spine) {
      const tall = 0.89 + n % 4 * 0.02;
      return { photo: meta.spine.src, lean, tall, thick: tall * meta.spine.ratio };
    }
    const thick = 0.07 + Math.min(meta.pages, 800) / 800 * 0.11;
    const tall = 0.84 + (n >>> 5) % 7 * 0.022;
    const art = [0.34, 0, 0.26][(n >>> 3) % 3];
    return { lean, tall, thick, art, ...await binding(meta), ...lettering(meta, thick, tall * (1 - art)) };
  }));
}
