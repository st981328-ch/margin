// Runs before first paint so that a chosen theme never flashes.
window.setTheme = (value) => {
  if (value === 'auto') localStorage.removeItem('margin_theme');
  else localStorage.setItem('margin_theme', value);
  apply();
};
function apply() {
  const choice = localStorage.getItem('margin_theme');
  const dark = choice ? choice === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#141a18' : '#dde2df');
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', apply);
apply();
