// Settings for one book: name, direction, offline copy, removal.
import * as lib from './library.js';
import { dayOf, setDay } from './notesdoc.js';
import { spineSheet } from './spinephoto.js';
import { h, sheet, confirmSheet, toast, megabytes } from './ui.js';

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

  const day = (key) => h('input.field', {
    type: 'date', disabled: true, onchange: (e) => lib.editNotes(id, (d) => setDay(d, key, e.target.value)),
  });
  const [started, finished] = [day('started'), day('finished')];
  lib.loadNotes(id).then((doc) => {
    started.value = dayOf(doc, 'started');
    finished.value = dayOf(doc, 'finished');
    started.disabled = finished.disabled = false;
  });

  const status = h('p.hint');
  const get = h('button.btn', { type: 'button' }, '下載整本');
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
      const ok = await confirmSheet('刪除這本書', `「${meta.title}」會從書庫和所有裝置移除${lib.readers.size > 1 ? '，其他使用者也會看不到' : ''}。重點和筆記會留在書庫，之後加入同一個檔案就會回來。`, '刪除');
      if (!ok) return;
      try {
        await lib.removeBook(id);
        toast('已刪除');
      } catch (err) {
        toast(lib.explain(err));
      }
    },
  }, '刪除這本書');

  const photo = h('input', {
    type: 'file', accept: 'image/*', hidden: true,
    onchange: (e) => {
      const [file] = e.target.files;
      if (!file) return;
      s.close();
      spineSheet(id, file);
    },
  });
  const plain = h('button.btn', { type: 'button', hidden: !meta.spine, onclick: () => { lib.editBook(id, { spine: null }); plain.hidden = true; } }, '改回預設');

  const s = sheet('這本書', [
    h('div.rows', {},
      h('label.form-row', {}, h('span', {}, '書名'), title),
      h('label.form-row', {}, h('span', {}, '作者'), author),
      h('label.form-row', {}, h('span', {}, '開始閱讀'), started),
      h('label.form-row', {}, h('span', {}, '讀完'), finished),
      h('label.form-row', {}, h('span', {}, '翻頁方向'), direction)),
    h('section', {}, h('h3', {}, '書背'), h('p.hint', {}, '用書背的照片或網路上的書封圖，書架上就會是真的書背。'),
      h('div.row', {}, h('button.btn', { type: 'button', onclick: () => photo.click() }, meta.spine ? '換一張照片' : '用照片換書背'), plain, photo)),
    h('section', {}, h('h3', {}, '離線閱讀'), status, h('div.row', {}, get, drop)),
    h('section', {}, remove),
  ]);
}
