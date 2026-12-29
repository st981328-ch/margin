// The collected notes of one book: filter, regroup, edit and export.
import * as lib from './library.js';
import { daysText, listItems, putItem } from './notesdoc.js';
import { toMarkdown } from './exporter.js';
import { cropImage, dot } from './entries.js';
import { h, iconButton, copyText, toast, sheet } from './ui.js';

export async function notesScreen(root, id) {
  const book = lib.books.get(id);
  if (!book) {
    location.replace('#/');
    return () => {};
  }
  const { meta } = book;
  let doc = await lib.loadNotes(id);
  let pdf = null;
  let dead = false;
  let by = localStorage.getItem('margin_notes_by') ?? 'page';
  let query = '';
  const only = new Set();

  const list = h('div.digest');
  const chips = h('div.chips', { role: 'group', 'aria-label': '依分類篩選' });
  const count = h('span.digest-count');
  const search = h('input.search-input', { type: 'search', placeholder: '在重點中搜尋', 'aria-label': '在重點中搜尋', oninput: (e) => { query = e.target.value.trim().toLowerCase(); render(); } });
  const group = h('div.choice', { role: 'group', 'aria-label': '排列方式' }, [['page', '依頁碼'], ['color', '依分類']].map(([key, name]) =>
    h('button', { type: 'button', 'data-key': key, onclick: () => { by = key; localStorage.setItem('margin_notes_by', key); render(); } }, name)));

  root.replaceChildren(h('main.notes-screen', {},
    h('header.notes-top', {},
      iconButton('back', '回到書中', () => { location.hash = `#/read/${id}`; }),
      h('span.fill'),
      h('button.btn', { type: 'button', onclick: exportSheet }, '匯出')),
    h('div.notes-title', {}, h('h1', {}, meta.title), meta.author && h('p', {}, meta.author), daysText(doc) && h('p', {}, daysText(doc)), count),
    h('div.notes-tools', {}, chips, group, search),
    list));

  const all = () => listItems(doc, ['hl', 'box', 'memo']);
  const shown = () => all().filter((it) => (!only.size || only.has(it.c))
    && (!query || `${it.t ?? ''}${it.n ?? ''}`.toLowerCase().includes(query)));

  function row(it) {
    const note = h('textarea.inline-note', {
      value: it.n ?? '', rows: 1, placeholder: '加上筆記', 'aria-label': '筆記',
      oninput: (e) => fit(e.target),
      onchange: (e) => lib.editNotes(id, (d) => putItem(d, { ...d.items[it.id], id: it.id, n: e.target.value.trim() })),
    });
    requestAnimationFrame(() => fit(note));
    return h('article.digest-row', {},
      h('a.margin-page', { href: `#/read/${id}/${it.p}`, title: '回到這一頁' }, h('span.n', {}, it.p), by === 'page' && dot(it.c)),
      h('div.digest-main', {},
        it.k === 'box' && pdf && cropImage(pdf, it),
        it.k === 'hl' && h('p.excerpt', {}, it.t || '（沒有文字）'),
        note));
  }

  const fit = (area) => { area.style.height = 'auto'; area.style.height = `${area.scrollHeight}px`; };

  function render() {
    const items = shown();
    const total = all();
    count.textContent = `${total.length} 則`;
    chips.replaceChildren(...lib.COLORS.flatMap((c) => {
      const n = total.filter((it) => it.c === c).length;
      if (!n) return [];
      return h('button.chip', {
        type: 'button', 'aria-pressed': String(only.has(c)),
        onclick: () => { only.has(c) ? only.delete(c) : only.add(c); render(); },
      }, dot(c), lib.label(c), h('b', {}, n));
    }));
    group.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.key === by)));
    const out = [];
    if (!items.length) {
      out.push(h('p.empty', {}, total.length ? '沒有符合條件的重點。' : '還沒有重點。回到書中，把想留下的句子畫起來，就會整理在這裡。'));
    } else if (by === 'color') {
      for (const c of [...lib.COLORS, undefined]) {
        const part = items.filter((it) => it.c === c);
        if (part.length) out.push(h('h2.digest-head', {}, c && dot(c), c ? lib.label(c) : '頁面筆記'), ...part.map(row));
      }
    } else {
      out.push(...items.map(row));
    }
    list.replaceChildren(...out);
  }

  function exportSheet() {
    const items = shown();
    const text = toMarkdown(meta, items, { by, label: lib.label, colors: lib.COLORS, days: daysText(doc) });
    const name = `${meta.title.replace(/[\\/:*?"<>|]/g, ' ')} 重點.md`;
    const file = new File([text], name, { type: 'text/markdown' });
    const canShare = navigator.canShare?.({ files: [file] });
    sheet('匯出重點', [
      h('p.hint', {}, `目前篩選出的 ${items.length} 則，Markdown 格式，可以直接貼進 Obsidian。`),
      h('pre.preview', {}, text),
      h('div.row-end', {},
        h('button.btn', { type: 'button', onclick: async () => toast(await copyText(text) ? '已複製' : '瀏覽器不允許複製') }, '複製'),
        canShare && h('button.btn', { type: 'button', onclick: () => navigator.share({ files: [file] }).catch(() => {}) }, '分享'),
        h('a.btn.primary', { href: URL.createObjectURL(file), download: name }, '下載 .md')),
    ]);
  }

  const onNotes = async (e) => {
    if (e.detail !== id) return;
    doc = await lib.loadNotes(id);
    if (!dead && !list.contains(document.activeElement)) render();
  };
  lib.bus.addEventListener('notes', onNotes);
  lib.bus.addEventListener('readers', render);
  render();
  if (all().some((it) => it.k === 'box')) {
    lib.openDoc(id).then(async (opened) => {
      if (dead) return opened.close();
      pdf = opened;
      await pdf.size(1);
      if (!dead) render();
    }).catch(() => {});
  }
  return () => {
    dead = true;
    lib.bus.removeEventListener('notes', onNotes);
    lib.bus.removeEventListener('readers', render);
    pdf?.close();
  };
}
