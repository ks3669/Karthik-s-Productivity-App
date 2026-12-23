// Runs before the app, so the page is painted in the right colours from the first moment.
// Must agree with src/core/theme/ThemeContext.tsx.
(function () {
  var b = document.body;
  var palette = 'monochrome';
  var mode = 'system';
  try {
    var h = (window.location.hash || '').replace(/^#/, '');
    b.setAttribute('data-view', /^(pomodoro|reminder|notes|settings|about)$/.test(h) ? h : 'home');

    var activeUid = window.localStorage.getItem('karthik_playground_active_uid_v1');
    // An account's own data is never readable here, only the colours it last used.
    var look = JSON.parse(window.localStorage.getItem(
      activeUid ? 'karthik_playground_look_v1' : 'karthik_playground_settings_v1'
    ) || 'null') || {};
    if (/^(classic|matcha|sandstone|lavender)$/.test(look.palette)) palette = look.palette;
    if (look.homeMode === 'dark' || look.homeMode === 'light') mode = look.homeMode;
  } catch (e) {}
  if (mode === 'system') {
    mode = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  b.setAttribute('data-theme-palette', palette);
  b.setAttribute('data-active-mode', mode);
})();
