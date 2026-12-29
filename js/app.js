import * as lib from './library.js';
import { readersScreen } from './readers.js';
import { shelfScreen } from './shelf.js';
import { readerScreen } from './reader.js';
import { notesScreen } from './notesview.js';

const root = document.getElementById('app');
let leave = () => {};
let turn = 0;

async function route() {
  const mine = ++turn;
  leave();
  leave = () => {};
  document.querySelectorAll('dialog').forEach((d) => d.close());
  document.querySelector('.toast')?.remove();
  const [, name, id, page] = location.hash.split('/');
  const screen = lib.needsReader() ? readersScreen : name === 'read' ? readerScreen : name === 'notes' ? notesScreen : shelfScreen;
  const done = await screen(root, id, +page || 0);
  if (mine === turn) leave = done;
  else done();
  window.scrollTo(0, 0);
}

// The typeface loads late on purpose; system fonts cover the first paint.
function loadFonts() {
  document.head.append(Object.assign(document.createElement('link'), {
    rel: 'stylesheet', crossOrigin: 'anonymous', href: 'https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@400;500&display=swap',
  }));
}

await lib.init();
addEventListener('hashchange', route);
lib.bus.addEventListener('switch', route);
await route();
loadFonts();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
