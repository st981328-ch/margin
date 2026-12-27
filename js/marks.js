// Drawing and editing of highlights, regions and page notes.
import { h, iconButton, copyText, toast } from './ui.js';
import { COLORS, label } from './library.js';

const place = ([x, y, w, hh]) => `left:${x / 100}%;top:${y / 100}%;width:${w / 100}%;height:${hh / 100}%`;

// A touch of padding makes line rects read as marker strokes.
const inflate = ([x, y, w, hh]) => [x - 20, y - hh * 0.06, w + 40, hh * 1.12];

export function paintMarks(layer, items) {
  const nodes = [];
  for (const it of items) {
    if (it.k === 'hl' || it.k === 'box') {
      it.r.forEach((r, i) => {
        const el = h(`div.mark.${it.k}.c-${it.c}`, { style: place(it.k === 'hl' ? inflate(r) : r) });
        el.dataset.id = it.id;
        if (it.n && i === it.r.length - 1) el.classList.add('noted');
        nodes.push(el);
      });
    }
  }
  if (items.some((it) => it.k === 'bm')) nodes.push(h('div.ribbon'));
  layer.replaceChildren(...nodes);
}

// Marker strokes that are not saved yet.
export function paintDraft(layer, rects, c) {
  layer.querySelectorAll('.draft').forEach((n) => n.remove());
  layer.append(...rects.map((r) => h(`div.draft.c-${c}`, { style: place(inflate(r)) })));
}

export function paintSelection(layer, sel) {
  layer.querySelectorAll('.pick, .grip').forEach((n) => n.remove());
  if (!sel?.rects.length) return;
  for (const r of sel.rects) layer.append(h(`div.pick${sel.box ? '.boxed' : ''}`, { style: place(r) }));
  if (sel.box) return;
  const first = sel.rects[0];
  const last = sel.rects[sel.rects.length - 1];
  layer.append(
    h('div.grip.start', { 'data-handle': 'start', style: `left:${first[0] / 100}%;top:${first[1] / 100}%;height:${first[3] / 100}%` }),
    h('div.grip.end', { 'data-handle': 'end', style: `left:${(last[0] + last[2]) / 100}%;top:${last[1] / 100}%;height:${last[3] / 100}%` }),
  );
}

export function flash(layer, rects) {
  const nodes = rects.map((r) => h('div.flash', { style: place(inflate(r)) }));
  layer.append(...nodes);
  setTimeout(() => nodes.forEach((n) => n.remove()), 2200);
}

export const swatches = (active, onpick) => h('div.swatches', { role: 'group', 'aria-label': '顏色分類' }, COLORS.map((c) =>
  h(`button.swatch.c-${c}`, {
    type: 'button', title: label(c), 'aria-label': label(c), 'aria-pressed': String(c === active), onclick: () => onpick(c),
  })));

export function selectionBar({ text, onmark, onnote }) {
  return h('div.bar', { role: 'toolbar', 'aria-label': '選取的文字' },
    swatches(null, onmark),
    h('button.bar-btn', { type: 'button', onclick: onnote }, '筆記'),
    h('button.bar-btn', {
      type: 'button',
      onclick: async () => toast(await copyText(text) ? '已複製' : '瀏覽器不允許複製'),
    }, '複製'));
}

function grow(area) {
  const fit = () => { area.style.height = 'auto'; area.style.height = `${area.scrollHeight + 2}px`; };
  area.addEventListener('input', fit);
  requestAnimationFrame(fit);
  return area;
}

// Editor card for one mark or page note.
export function markCard({ item, onchange, ondelete, onclose, focus }) {
  const note = grow(h('textarea.note-input', {
    value: item.n ?? '', placeholder: item.k === 'memo' ? '這一頁想到什麼' : '寫下你的想法', rows: 2, 'aria-label': '筆記',
    onchange: (e) => onchange({ n: e.target.value.trim() }),
  }));
  const card = h('div.card', { role: 'dialog', 'aria-label': '編輯重點' },
    h('header', {},
      item.k === 'memo' ? h('strong', {}, `第 ${item.p} 頁的筆記`) : swatches(item.c, (c) => onchange({ c })),
      h('span.fill'),
      iconButton('trash', '刪除', ondelete),
      iconButton('close', '關閉', onclose)));
  if (item.k === 'hl' || item.t) {
    card.append(grow(h('textarea.excerpt-input', {
      value: item.t ?? '', rows: 1, 'aria-label': '重點文字，可修正錯字', spellcheck: false,
      onchange: (e) => onchange({ t: e.target.value.trim() }),
    })));
  }
  card.append(note);
  if (focus) requestAnimationFrame(() => note.focus({ preventScroll: true }));
  return card;
}
