// App settings: library connection, category names, appearance.
import * as lib from './library.js';
import { readerSection } from './readers.js';
import { h, sheet, toast, ago } from './ui.js';

const tokenLink = () => {
  const q = new URLSearchParams({
    name: 'Margin', description: 'Margin reader', target_name: lib.repoName().split('/')[0], expires_in: '366', contents: 'write',
  });
  return `https://github.com/settings/personal-access-tokens/new?${q}`;
};

export function settingsSheet() {
  const link = h('section');
  const who = lib.currentReader() && readerSection();

  function renderLink() {
    if (who) who.hidden = !lib.sync.on;
    if (lib.sync.on) {
      link.replaceChildren(
        h('h3', {}, '書庫'),
        h('p.hint', {}, `已連接 ${lib.repoName()}，${lib.sync.error || `上次同步：${ago(lib.sync.last)}`}`),
        h('div.row', {},
          h('button.btn', { type: 'button', onclick: async () => { await lib.syncNow(); renderLink(); } }, '立即同步'),
          h('button.btn', { type: 'button', onclick: async () => { await lib.disconnect(); renderLink(); } }, '中斷連接')));
      return;
    }
    const token = h('input.field', { type: 'password', autocomplete: 'off', placeholder: 'github_pat_…', 'aria-label': 'GitHub 金鑰' });
    const repo = h('input.field', { type: 'text', value: lib.repoName(), autocapitalize: 'off', spellcheck: false });
    const go = h('button.btn.primary', { type: 'submit' }, '連接');
    link.replaceChildren(h('form', {
      onsubmit: async (e) => {
        e.preventDefault();
        if (!token.value.trim()) return;
        go.disabled = true;
        go.textContent = '連接中';
        try {
          await lib.connect(token.value, repo.value);
          toast('已連接書庫');
          renderLink();
        } catch (err) {
          toast(lib.explain(err));
          go.disabled = false;
          go.textContent = '連接';
        }
      },
    },
    h('h3', {}, '書庫'),
    h('p.hint', {}, '書和筆記存在你自己的 GitHub 私密 repo。每台裝置貼一次金鑰就會同步。'),
    h('ol.steps', {},
      h('li', {}, '打開 ', h('a', { href: tokenLink(), target: '_blank', rel: 'noopener' }, '建立金鑰的頁面')),
      h('li', {}, 'Repository access 選 Only select repositories，挑 ', h('b', {}, lib.repoName().split('/')[1])),
      h('li', {}, '確認 Contents 是 Read and write，產生後貼到下面')),
    h('div.rows', {},
      h('label.form-row', {}, h('span', {}, '金鑰'), token),
      h('label.form-row', {}, h('span', {}, 'Repo'), repo)),
    h('div.row-end', {}, go)));
  }
  renderLink();

  const chosen = () => localStorage.getItem('margin_theme') ?? 'auto';
  const theme = h('div.choice', { role: 'group', 'aria-label': '外觀' },
    [['auto', '跟隨系統'], ['light', '淺色'], ['dark', '深色']].map(([v, name]) => h('button', {
      type: 'button', 'data-value': v, 'aria-pressed': String(chosen() === v),
      onclick: () => {
        window.setTheme(v);
        theme.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === v)));
      },
    }, name)));

  sheet('設定', [
    who,
    link,
    h('section', {}, h('h3', {}, '螢光筆分類'),
      h('div.rows', {}, lib.COLORS.map((c) => h('label.form-row.color-row', {}, h(`span.dot.c-${c}`),
        h('input.field', { type: 'text', value: lib.label(c), maxLength: 12, 'aria-label': '分類名稱', onchange: (e) => lib.setLabel(c, e.target.value) }))))),
    h('section', {}, h('h3', {}, '外觀'), theme),
  ]);
}
