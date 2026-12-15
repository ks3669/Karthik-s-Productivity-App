(function () {
  try {
    var b = document.body;
    var h = (window.location.hash || '').replace(/^#/, '');
    var v =
      h === 'pomodoro' || h === 'reminder' || h === 'notes' || h === 'settings' || h === 'gmail'
        ? h
        : 'home';
    b.setAttribute('data-view', v);

    var raw = window.localStorage.getItem('karthik_playground_themes_v1');
    var pomoMode = 'light';
    var remMode = 'light';
    var notesMode = 'light';
    if (raw) {
      var t = JSON.parse(raw);
      if (t && t.pomodoro === 'dark') pomoMode = 'dark';
      if (t && t.reminder === 'dark') remMode = 'dark';
      if (t && t.notes === 'dark') notesMode = 'dark';
    }
    b.setAttribute('data-pomo-theme', pomoMode);
    b.setAttribute('data-rem-theme', remMode);
    b.setAttribute('data-notes-theme', notesMode);

    var activeUid = window.localStorage.getItem('karthik_playground_active_uid_v1');
    var settingsKey = activeUid
      ? 'u_' + activeUid + '::karthik_playground_settings_v1'
      : 'karthik_playground_settings_v1';
    var homeMode = 'light';
    var sRaw = window.localStorage.getItem(settingsKey);
    if (sRaw) {
      var s = JSON.parse(sRaw);
      if (s && (s.palette === 'matcha' || s.palette === 'sandstone' || s.palette === 'lavender')) {
        b.setAttribute('data-theme-palette', s.palette);
      } else {
        b.setAttribute('data-theme-palette', 'classic');
      }
      if (s && s.homeMode === 'dark') homeMode = 'dark';
    } else {
      b.setAttribute('data-theme-palette', 'classic');
    }
    b.setAttribute('data-home-theme', homeMode);

    var activeMode =
      v === 'pomodoro'
        ? pomoMode
        : v === 'reminder'
          ? remMode
          : v === 'notes'
            ? notesMode
            : homeMode;
    b.setAttribute('data-active-mode', activeMode);

    var pomoKey = activeUid
      ? 'u_' + activeUid + '::karthik_playground_pomodoro_v1'
      : 'karthik_playground_pomodoro_v1';
    var pRaw = window.localStorage.getItem(pomoKey);
    if (pRaw) {
      var p = JSON.parse(pRaw);
      if (p && (p.currentMode === 'short' || p.currentMode === 'long')) {
        b.setAttribute('data-mode', p.currentMode);
      }
    }
  } catch (e) {}
})();
