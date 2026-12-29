// Home: books stand on a shelf by their spines, the one being read faces out.
import * as lib from './library.js';
import { dayOf, daysText, listItems } from './notesdoc.js';
import { settingsSheet } from './settings.js';
import { bookSheet } from './booksheet.js';
import { dress } from './spine.js';
import { h, icon, iconButton, toast } from './ui.js';

let importing = '';
let picked = null;
lib.bus.addEventListener('switch', () => { picked = null; });

export async function shelfScreen(root) {
  let dead = false;
  const picker = h('input', { type: 'file', accept: 'application/pdf,.pdf', multiple: true, hidden: true, onchange: (e) => { add([...e.target.files]); e.target.value = ''; } });
  const status = h('button.sync-state', { type: 'button', onclick: () => (lib.sync.on ? lib.syncNow() : settingsSheet()) });
  const who = h('button.who-now', { type: 'button', title: '切換使用者', onclick: () => settingsSheet() });
  const main = h('div.shelf-main');
  const count = h('sup');
  root.replaceChildren(h('main.shelf', {},
    h('header.shelf-top', {},
      h('span.logo', { 'aria-hidden': 'true' }), h('span.fill'), status, who, iconButton('plus', '加入 PDF', () => picker.click()), iconButton('gear', '設定', () => settingsSheet())),
    h('h1.wordmark', { 'aria-label': 'Margin' }, 'MARGIN', count),
    main, picker));

  async function add(files) {
    for (const file of files) {
      try {
        const { id, known } = await lib.importPdf(file, (step) => { importing = `${file.name}：${step}`; renderImport(); });
        picked = id;
        await render();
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
    const { on, error, upload } = lib.sync;
    const up = Object.values(upload)[0];
    // Quiet while all is well; the last sync time is in the settings.
    status.textContent = !on ? '連接書庫' : error || (up !== undefined ? `上傳中 ${Math.round(up * 100)}%` : '');
    status.hidden = !status.textContent;
    status.classList.toggle('bad', !!error);
    status.classList.toggle('off', !on);
  }

  function renderWho() {
    who.textContent = lib.readers.get(lib.currentReader())?.name ?? '';
    who.hidden = lib.readers.size < 2 || !who.textContent;
  }

  // --- the shelf ----------------------------------------------------------------
  let rows = [];
  let row = null;
  let browsed = false;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const current = () => rows.find((b) => b.id === picked) ?? rows[0];

  function volume(book, look) {
    const { meta } = book;
    const style = Object.entries({
      thick: look.thick, tall: look.tall, ratio: meta.ratio, lean: `${look.lean}deg`,
      slack: Math.abs(Math.sin(look.lean * Math.PI / 180)) * look.tall,
      ...(look.photo ? {} : { size: look.size, cloth: look.cloth, ink: look.ink, art: look.art }),
    }).map(([k, v]) => `--${k}:${v}`).join(';');
    const spine = look.photo
      ? h('span.spine.photo', {}, h('img', { src: look.photo, alt: '', draggable: false }))
      : h('span.spine', { 'aria-hidden': 'true' },
        h('span.lettering', {}, h('span', {}, look.name), look.author && h('small', {}, look.author)),
        look.art > 0 && h('span.art', {}, h('img', { src: meta.cover, alt: '', draggable: false })));
    return h(`a.vol.${look.lean > 0 ? 'right' : 'left'}`, {
      href: `#/read/${book.id}`, style, 'data-id': book.id, draggable: false,
      onclick: (e) => {
        if (book.id === picked) return;
        e.preventDefault();
        pick(book.id);
      },
    },
    spine,
    h('span.front', {}, h('img', { src: meta.cover, alt: '', draggable: false })));
  }

  function pick(id) {
    browsed = false;
    picked = id;
    settle(true);
  }

  // Turn the picked book to face out, and match the words around it.
  function settle(moving) {
    const book = current();
    picked = book.id;
    const { meta, page, marks, days, finished } = book;
    for (const el of row.querySelectorAll('.vol[data-id]')) {
      const open = el.dataset.id === picked;
      el.classList.toggle('open', open);
      const { title } = rows.find((b) => b.id === el.dataset.id).meta;
      el.setAttribute('aria-label', open ? `翻開 ${title}` : title);
      if (open) el.setAttribute('aria-current', 'true');
      else el.removeAttribute('aria-current');
    }
    row.querySelector('.jotter')?.remove();
    if (marks.length) {
      row.querySelector('.open').after(h('a.jotter', { href: `#/notes/${picked}`, tabIndex: -1, 'aria-hidden': 'true' }, `重點 ${marks.length}`));
    }
    const words = finished ? ['ALREADY', 'READ'] : page > 1 ? ['NOW', 'READING'] : ['COMING', 'NEXT'];
    banner.replaceChildren(words[0], ' ', h('br'), words[1]);
    now.replaceChildren(h('div.now-text', {},
      h('h2', {}, h('a', { href: `#/read/${picked}` }, meta.title)),
      h('p.numbers', {}, [meta.author, page > 1 ? `${page} / ${meta.pages}` : `${meta.pages} 頁`].filter(Boolean).join('　')),
      days && h('p.numbers', {}, days),
      h('div.row', {},
        h('a.btn.primary', { href: `#/read/${picked}` }, page > 1 ? '繼續讀' : '開始讀'),
        h('a.btn', { href: `#/notes/${picked}` }, `重點 ${marks.length}`),
        iconButton('more', '這本書的設定', () => bookSheet(picked)))));
    centre(moving && !reduced.matches);
  }

  // Keep the open book in the middle while the row changes width.
  function centre(moving) {
    const step = () => {
      const el = row.querySelector('.open');
      if (!el || dead) return false;
      const want = el.offsetLeft + el.offsetWidth / 2 - row.clientWidth / 2;
      const left = 1 - Math.min(1, (performance.now() - t0) / 480);
      row.scrollLeft = moving ? want + (from - want) * left ** 3 : want;
      return moving && left > 0;
    };
    const t0 = performance.now();
    const from = row.scrollLeft;
    const run = () => { if (step()) requestAnimationFrame(run); };
    run();
  }

  const banner = h('p.banner', { 'aria-hidden': 'true' });
  const now = h('section.now');

  async function render() {
    const found = await Promise.all([...lib.books.values()].map(async (book) => {
      const doc = await lib.loadNotes(book.id);
      const marks = listItems(doc, ['hl', 'box', 'memo']);
      return { ...book, days: daysText(doc), finished: !!dayOf(doc, 'finished'), page: doc.progress.p, when: Math.max(doc.progress.u, book.meta.added), marks };
    }));
    // Books keep their place in the order they arrived; the last one read faces out.
    found.sort((a, b) => a.meta.added - b.meta.added);
    const looks = await dress(found);
    if (dead) return;
    rows = found;
    count.textContent = rows.length || '';
    const blank = () => h('button.vol.blank', { type: 'button', 'aria-label': '加入 PDF', onclick: () => picker.click() }, icon('plus'));
    if (!rows.length) {
      banner.replaceChildren('EMPTY', ' ', h('br'), 'SHELF');
      now.replaceChildren(
        h('h2', {}, '把第一本書放進來'),
        h('p.numbers', {}, '選一個 PDF，或直接把檔案拖進視窗。'),
        h('div.row', {},
          h('button.btn.primary', { type: 'button', onclick: () => picker.click() }, '加入 PDF'),
          !lib.sync.on && h('button.btn', { type: 'button', onclick: () => settingsSheet() }, '連接書庫')));
      row = h('div.case', {}, blank());
      main.replaceChildren(banner, row, progressLine, now);
      return;
    }
    if (!rows.some((b) => b.id === picked)) picked = rows.reduce((a, b) => (b.when > a.when ? b : a)).id;
    const kept = row?.scrollLeft;
    row = h('div.case', {
      onwheel: (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { browsed = true; row.scrollLeft += e.deltaY; } },
      ontouchmove: () => { browsed = true; },
      onkeydown: (e) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        const next = step && rows[rows.indexOf(current()) + step];
        if (!next) return;
        e.preventDefault();
        pick(next.id);
        row.querySelector('.open').focus({ preventScroll: true });
      },
    }, rows.map((b, i) => volume(b, looks[i])), rows.length < 4 && blank());
    main.replaceChildren(banner, row, progressLine, now);
    settle(false);
    if (browsed) row.scrollLeft = kept;
  }

  const drag = (e) => {
    if (![...(e.dataTransfer?.types ?? [])].includes('Files')) return;
    e.preventDefault();
    root.classList.toggle('dropping', e.type === 'dragover');
    if (e.type === 'drop') add([...e.dataTransfer.files]);
  };
  const events = ['dragover', 'dragleave', 'drop'];
  events.forEach((t) => addEventListener(t, drag));
  const watch = ['books', 'notes', 'readers'];
  watch.forEach((t) => lib.bus.addEventListener(t, render));
  lib.bus.addEventListener('sync', renderSync);
  lib.bus.addEventListener('readers', renderWho);
  const clock = setInterval(renderSync, 30000);
  renderImport();
  renderSync();
  renderWho();
  await render();
  return () => {
    dead = true;
    clearInterval(clock);
    events.forEach((t) => removeEventListener(t, drag));
    watch.forEach((t) => lib.bus.removeEventListener(t, render));
    lib.bus.removeEventListener('sync', renderSync);
    lib.bus.removeEventListener('readers', renderWho);
  };
}
