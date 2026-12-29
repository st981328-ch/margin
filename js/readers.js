// Who is reading: asked once per device, changed later in the settings.
import * as lib from './library.js';
import { h } from './ui.js';

function nameForm(action) {
  const name = h('input.field', { type: 'text', maxLength: 12, placeholder: '名字', autocomplete: 'off', 'aria-label': '新使用者的名字' });
  const go = h('button.btn.primary', { type: 'submit' }, action);
  return h('form.name-form', {
    onsubmit: async (e) => {
      e.preventDefault();
      const text = name.value.trim();
      if (!text) return;
      go.disabled = true;
      const known = [...lib.readers].find(([, who]) => who.name === text);
      await (known ? lib.chooseReader(known[0]) : lib.addReader(text));
    },
  }, name, go);
}

export async function readersScreen(root) {
  const names = h('div.who-list');
  const form = nameForm('開始讀');
  let ready = false;
  let adding = false;
  root.replaceChildren(h('main.who', {},
    h('header.shelf-top', {}, h('span.logo', { 'aria-hidden': 'true' })),
    h('p.banner', { 'aria-hidden': 'true' }, 'WHO IS', h('br'), 'READING'),
    names,
    h('p.hint', {}, '書架大家共用，進度、重點和筆記各自分開。')));

  function render() {
    const { busy, error } = lib.sync;
    ready ||= lib.readers.size > 0 || (!busy && !error);
    // Leave the form alone while someone is typing in it.
    if (names.contains(form)) return;
    if (!ready) {
      names.replaceChildren(h('p.hint', {}, error || '正在讀取書庫'), ...(error ? [h('div.row', {},
        h('button.btn', { type: 'button', onclick: () => lib.syncNow() }, '重試'),
        h('button.btn', { type: 'button', onclick: () => lib.disconnect() }, '重貼金鑰'))] : []));
      return;
    }
    const known = [...lib.readers].map(([id, who]) => h('button.name', { type: 'button', onclick: () => lib.chooseReader(id) }, who.name));
    if (!known.length) adding = true;
    names.replaceChildren(...known, adding ? form
      : h('button.name.new', { type: 'button', onclick: () => { adding = true; render(); form.querySelector('input').focus(); } }, '新增使用者'));
  }

  const events = ['readers', 'sync'];
  events.forEach((t) => lib.bus.addEventListener(t, render));
  render();
  return () => events.forEach((t) => lib.bus.removeEventListener(t, render));
}

export function readerSection() {
  const me = lib.currentReader();
  const form = nameForm('新增');
  form.hidden = true;
  const choice = h('div.choice.names', { role: 'group', 'aria-label': '使用者' },
    [...lib.readers].map(([id, who]) => h('button', {
      type: 'button', 'aria-pressed': String(id === me), onclick: () => id !== me && lib.chooseReader(id),
    }, who.name)),
    h('button', { type: 'button', onclick: () => { form.hidden = false; form.querySelector('input').focus(); } }, '新增'));
  const name = h('input.field', {
    type: 'text', value: lib.readers.get(me)?.name ?? '', maxLength: 12, autocomplete: 'off',
    onchange: (e) => {
      const text = e.target.value.trim();
      if (!text) return;
      lib.renameReader(text);
      choice.querySelector('[aria-pressed="true"]').textContent = text;
    },
  });
  return h('section', {}, h('h3', {}, '使用者'),
    h('p.hint', {}, '書架大家共用，進度、重點和筆記各自分開。'),
    choice, form,
    h('div.rows', {}, h('label.form-row', {}, h('span', {}, '我的名字'), name)));
}
