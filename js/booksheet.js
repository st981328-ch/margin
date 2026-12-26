// Settings for one book: name, direction, offline copy, removal.
import * as lib from './library.js';
import { h, icon, sheet, confirmSheet, toast, megabytes } from './ui.js';

export function bookSheet(id) {
  const { meta } = lib.books.get(id);
  const title = h('input.field', {
    type: 'text', value: meta.title, onchange: (e) => e.target.value.trim() && lib.editBook(id, { title: e.target.value.trim() }),
  });
  const author = h('input.field', {
    type: 'text', value: meta.author ?? '', placeholder: '選填', onchange: (e) => lib.editBook(id, { author: e.target.value.trim() }),
  });
  const direction = h('select.field', { onchange: (e) => lib.editBook(id, { rtl: e.target.value === 'rtl' }) },
    h('option', { value: 'ltr', selected: !meta.rtl }, '由左往右（橫排書）'),
    h('option', { value: 'rtl', selected: !!meta.rtl }, '由右往左（直排書、日漫）'));

  const status = h('p.hint');
  const get = h('button.btn', { type: 'button' }, icon('down'), '下載整本');
  const drop = h('button.btn', { type: 'button' }, '清除下載');
  const refresh = async () => {
    const n = await lib.storedParts(id);
    const whole = n >= meta.parts;
    status.textContent = whole
      ? `整本都在這台裝置（${megabytes(meta.size)}），沒有網路也能讀。`
      : `這台裝置已有 ${megabytes(n * meta.part)}，全書 ${megabytes(meta.size)}。平常讀到哪裡就載到哪裡。`;
    get.hidden = whole;
    drop.hidden = !n || !!lib.books.get(id)?.local;
  };
  get.onclick = async () => {
    get.disabled = true;
    try {
      await lib.download(id, (f) => { status.textContent = `下載中 ${Math.round(f * 100)}%`; });
    } catch (err) {
      toast(lib.explain(err));
    }
    get.disabled = false;
    refresh();
  };
  drop.onclick = async () => {
    try {
      await lib.freeSpace(id);
      toast('已清除下載，重點和筆記都還在');
    } catch (err) {
      toast(lib.explain(err));
    }
    refresh();
  };
  refresh();

  const remove = h('button.btn.danger', {
    type: 'button',
    onclick: async () => {
      s.close();
      const ok = await confirmSheet('刪除這本書', `「${meta.title}」會從書庫和所有裝置移除。重點和筆記會留在書庫，之後加入同一個檔案就會回來。`, '刪除');
      if (!ok) return;
      try {
        await lib.removeBook(id);
        toast('已刪除');
      } catch (err) {
        toast(lib.explain(err));
      }
    },
  }, icon('trash'), '刪除這本書');

  const s = sheet('這本書', [
    h('label.form-row', {}, h('span', {}, '書名'), title),
    h('label.form-row', {}, h('span', {}, '作者'), author),
    h('label.form-row', {}, h('span', {}, '翻頁方向'), direction),
    h('section', {}, h('h3', {}, '離線閱讀'), status, h('div.row', {}, get, drop)),
    h('section', {}, remove),
  ]);
}
