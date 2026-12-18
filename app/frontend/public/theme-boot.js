// Applies the saved theme before first paint to avoid a flash of the wrong theme.
(function () {
  try {
    var t = localStorage.getItem('fv.theme') || 'light';
    if (t === 'system') t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', t);
    if (localStorage.getItem('fv.reducedMotion') === '1') document.documentElement.setAttribute('data-reduced-motion', '1');
  } catch (e) {}
})();
