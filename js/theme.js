// Runs before first paint so that neither the theme nor the shelf background flashes.
window.setTheme = (value) => {
  if (value === 'auto') localStorage.removeItem('margin_theme');
  else localStorage.setItem('margin_theme', value);
  apply();
};
function apply() {
  const choice = localStorage.getItem('margin_theme');
  const dark = choice ? choice === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  const shelf = !/^#\/(read|notes)\//.test(location.hash);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.screen = shelf ? 'shelf' : 'page';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#121212' : shelf ? '#ebeae7' : '#ffffff');
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', apply);
addEventListener('hashchange', apply);
apply();
