export const THEME_INIT_JS = `(function () {
  try {
    var t = localStorage.getItem('ainfo-theme');
    if (t === 'light' || t === 'dark') {
      document.documentElement.setAttribute('data-theme', t);
    }
  } catch (e) {}
})();
`;
