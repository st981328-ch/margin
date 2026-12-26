// One collected highlight, as shown in the side panel and the notes page.
import { h } from './ui.js';
import { label } from './library.js';

const lazy = new IntersectionObserver((seen) => {
  for (const s of seen) {
    if (!s.isIntersecting) continue;
    lazy.unobserve(s.target);
    s.target.load();
  }
}, { rootMargin: '300px' });

const crops = new Map();

export function cropImage(doc, it) {
  const img = h('img.crop', { alt: it.t || `第 ${it.p} 頁的框選畫面` });
  img.style.aspectRatio = `${it.r[0][2] * doc.guess(it.p).w} / ${it.r[0][3] * doc.guess(it.p).h}`;
  img.load = async () => {
    const key = `${doc.pdf.fingerprints[0]}:${it.p}:${it.r[0]}`;
    try {
      if (!crops.has(key)) crops.set(key, await doc.crop(it.p, it.r[0]));
      img.src = crops.get(key);
      if (crops.size > 60) crops.delete(crops.keys().next().value);
    } catch { /* offline page: the caption still shows */ }
  };
  lazy.observe(img);
  return img;
}

export const dot = (c) => (c
  ? h(`span.dot.c-${c}`, { role: 'img', 'aria-label': label(c), title: label(c) })
  : h('span.dot.none'));

export function entryRow(it, { doc, onopen, here }) {
  return h(`button.entry${here ? '.here' : ''}`, { type: 'button', onclick: onopen },
    h('span.page-tag', {}, it.p), dot(it.c),
    h('span.entry-main', {},
      it.k === 'box' && doc && cropImage(doc, it),
      it.k === 'hl' && h('span.excerpt', {}, it.t || '（沒有文字）'),
      it.n && h('span.note', {}, it.n)));
}
