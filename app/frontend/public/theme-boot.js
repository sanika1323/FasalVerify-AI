// Applies the saved theme before first paint to avoid a flash of the wrong theme.
(function () {
  try {
    var t = localStorage.getItem('fv.theme') || 'light';
    if (t === 'system') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    var root = document.documentElement;
    root.setAttribute('data-theme', t);
    var m = document.querySelector('meta[name=theme-color]');
    if (m) m.setAttribute('content', t === 'dark' ? '#0B1220' : '#F5F7FA');
    if (localStorage.getItem('fv.reducedMotion') === '1') root.setAttribute('data-reduced-motion', '1');
  } catch (e) {}
})();
