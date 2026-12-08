(function () {
  try {
    var saved = localStorage.getItem('typst-presenter-theme');
    var theme =
      saved === 'light' || saved === 'dark'
        ? saved
        : window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches
          ? 'light'
          : 'dark';
    document.documentElement.classList.toggle('dark', theme === 'dark');
    var metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', theme === 'dark' ? '#0B0C0E' : '#E8EAEE');
  } catch (e) {}
})();
