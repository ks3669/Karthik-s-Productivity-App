// Runs in the head, before there is a page to paint. So the very first thing people see already has
// the right colours. Must agree with src/core/theme/ThemeContext.tsx.
(function () {
  var palette = 'velvet';
  var mode = 'system';
  var view = 'home';
  var backdrop = 'picture';
  var hour = new Date().getHours();
  try {
    var h = (window.location.hash || '').replace(/^#/, '');
    if (/^(calendar|pomodoro|reminder|notes|settings|about)$/.test(h)) view = h;

    var activeUid = window.localStorage.getItem('karthik_playground_active_uid_v1');
    // An account's own data is never readable here, only the colours it last used.
    var look = JSON.parse(window.localStorage.getItem(
      activeUid ? 'karthik_playground_look_v1' : 'karthik_playground_settings_v1'
    ) || 'null') || {};
    if (/^(velvet|monochrome|classic|matcha|sandstone|lavender)$/.test(look.palette)) palette = look.palette;
    if (look.homeMode === 'dark' || look.homeMode === 'light') mode = look.homeMode;
    if (/^(colors|plain)$/.test(look.backdrop)) backdrop = look.backdrop;
    if (backdrop === 'plain') palette = 'monochrome';
  } catch (e) {}
  if (mode === 'system') {
    mode = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function dress(body) {
    body.setAttribute('data-view', view);
    body.setAttribute('data-theme-palette', palette);
    body.setAttribute('data-active-mode', mode);
    body.setAttribute('data-backdrop', backdrop);
    body.setAttribute('data-sky', hour >= 4 && hour < 17 ? 'sun' : 'moon');
  }
  if (document.body) return dress(document.body);
  // The page itself comes a moment later. This runs right when it does, still before it is painted.
  new MutationObserver(function (changes, waiting) {
    if (!document.body) return;
    waiting.disconnect();
    dress(document.body);
  }).observe(document.documentElement, { childList: true });
})();
