// Book shelf: continue reading, all books, adding new ones.
import * as lib from './library.js';
import { listItems } from './notesdoc.js';
import { settingsSheet } from './settings.js';
import { bookSheet } from './booksheet.js';
import { h, icon, iconButton, toast, ago } from './ui.js';

let importing = '';

export async function shelfScreen(root) {
  let dead = false;
  const picker = h('input', { type: 'file', accept: 'application/pdf,.pdf', multiple: true, hidden: true, onchange: (e) => { add([...e.target.files]); e.target.value = ''; } });
  const status = h('button.sync-state', { type: 'button', onclick: () => (lib.sync.on ? lib.syncNow() : settingsSheet()) });
  const main = h('div.shelf-main');
  root.replaceChildren(h('main.shelf', {},
    h('header.shelf-top', {},
      h('h1.wordmark', {}, h('span', {}, '頁邊')),
      h('span.fill'), status, iconButton('gear', '設定', () => settingsSheet())),
    main, picker));

  async function add(files) {
    for (const file of files) {
      try {
        const { known } = await lib.importPdf(file, (step) => { importing = `${file.name}：${step}`; renderImport(); });
        toast(known ? '這本書已經在書架上' : '已加入書架');
      } catch (err) {
        toast(lib.explain(err));
      }
    }
    importing = '';
    renderImport();
  }

  const progressLine = h('p.importing', { role: 'status' });
  const renderImport = () => { progressLine.textContent = importing; progressLine.hidden = !importing; };

  function renderSync() {
    const { on, busy, error, last, upload } = lib.sync;
    const up = Object.values(upload)[0];
    status.textContent = !on ? '尚未連接書庫' : error || (up !== undefined ? `上傳中 ${Math.round(up * 100)}%` : busy ? '同步中' : `已同步 ${ago(last)}`);
    status.classList.toggle('bad', !!error);
    status.classList.toggle('off', !on);
  }

  const cover = (meta) => h('span.cover', { style: `aspect-ratio:1/${meta.ratio}` }, h('img', { src: meta.cover, alt: '' }));

  async function render() {
    const rows = await Promise.all([...lib.books.values()].map(async (book) => {
      const doc = await lib.loadNotes(book.id);
      const marks = listItems(doc, ['hl', 'box', 'memo']);
      return { ...book, page: doc.progress.p, when: Math.max(doc.progress.u, book.meta.added), marks };
    }));
    if (dead) return;
    rows.sort((a, b) => b.when - a.when);
    const addTile = h('button.add-tile', { type: 'button', onclick: () => picker.click() }, icon('plus'), h('span', {}, '加入 PDF'));

    if (!rows.length) {
      main.replaceChildren(h('section.first', {},
        h('h2', {}, '把第一本書放進來'),
        h('p', {}, '選一個 PDF，或直接把檔案拖進視窗。'),
        h('button.btn.primary', { type: 'button', onclick: () => picker.click() }, icon('plus'), '加入 PDF'),
        !lib.sync.on && h('button.btn', { type: 'button', onclick: () => settingsSheet() }, '連接書庫'),
        progressLine));
      return;
    }
    const [now, ...rest] = rows;
    const quote = [...now.marks].filter((m) => m.t && m.k === 'hl').sort((a, b) => b.a - a.a)[0];
    const hero = h('section.now', {},
      h('a.now-cover', { href: `#/read/${now.id}`, 'aria-label': `繼續讀 ${now.meta.title}` }, cover(now.meta)),
      h('div.now-text', {},
        h('h2', {}, h('a', { href: `#/read/${now.id}` }, now.meta.title)),
        now.meta.author && h('p.author', {}, now.meta.author),
        quote && h('blockquote', {}, h(`span.stroke.c-${quote.c}`, {}, quote.t.replace(/\s*\n\s*/g, ' ').slice(0, 90)), h('cite', {}, `p. ${quote.p}`)),
        h('div.now-progress', {}, h('i', { style: `width:${now.page / now.meta.pages * 100}%` })),
        h('p.numbers', {}, `讀到 ${now.page} / ${now.meta.pages} 頁`),
        h('div.row', {},
          h('a.btn.primary', { href: `#/read/${now.id}` }, now.page > 1 ? '繼續讀' : '開始讀'),
          h('a.btn', { href: `#/notes/${now.id}` }, `重點 ${now.marks.length}`),
          iconButton('more', '這本書的設定', () => bookSheet(now.id)))));
    const grid = h('section.grid', {}, rest.map((b) => h('div.book', {},
      h('a', { href: `#/read/${b.id}` }, cover(b.meta), h('strong', {}, b.meta.title)),
      h('p.numbers', {}, `${Math.round(b.page / b.meta.pages * 100)}%`,
        h('a', { href: `#/notes/${b.id}` }, `重點 ${b.marks.length}`),
        iconButton('more', '這本書的設定', () => bookSheet(b.id))))), addTile);
    main.replaceChildren(hero, progressLine, grid);
  }

  const drag = (e) => {
    if (![...(e.dataTransfer?.types ?? [])].includes('Files')) return;
    e.preventDefault();
    root.classList.toggle('dropping', e.type === 'dragover');
    if (e.type === 'drop') add([...e.dataTransfer.files]);
  };
  const events = ['dragover', 'dragleave', 'drop'];
  events.forEach((t) => addEventListener(t, drag));
  const watch = ['books', 'notes', 'labels'];
  watch.forEach((t) => lib.bus.addEventListener(t, render));
  lib.bus.addEventListener('sync', renderSync);
  const clock = setInterval(renderSync, 30000);
  renderImport();
  renderSync();
  await render();
  return () => {
    dead = true;
    clearInterval(clock);
    events.forEach((t) => removeEventListener(t, drag));
    watch.forEach((t) => lib.bus.removeEventListener(t, render));
    lib.bus.removeEventListener('sync', renderSync);
  };
}
