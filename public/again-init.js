// Runs in the head. On weak wifi a file can get lost on the way. Without the app the page would stay empty, and
// without its styles everything would lie about in black and white. So both are asked for again, a few times.
(function () {
  var WAITS = [0.5, 1, 3, 9, 20, 30];
  var KEY = 'loaded-again';

  function after(tries, go) {
    setTimeout(function () {
      if (navigator.onLine === false) window.addEventListener('online', go, { once: true });
      else go();
    }, WAITS[tries] * 1000);
  }

  // The new one stands where the lost one stood, because later styles win over earlier ones.
  // `src/core/utils/askAgain.ts` waits until none of them is marked as lost.
  function styleAgain(link) {
    var tries = Number(link.getAttribute('data-lost'));
    link.setAttribute('data-lost', tries);
    if (tries < WAITS.length) after(tries, function () {
      var next = link.cloneNode();
      next.setAttribute('data-lost', tries + 1);
      next.addEventListener('load', function () { next.removeAttribute('data-lost'); });
      link.replaceWith(next);
    });
  }

  // How often it was tried is kept in this tab, and forgotten after a while.
  function triesSoFar() {
    try {
      var last = JSON.parse(sessionStorage.getItem(KEY)) || { tries: 0, at: 0 };
      var tries = Date.now() - last.at < 120000 ? last.tries : 0;
      sessionStorage.setItem(KEY, JSON.stringify({ tries: tries + 1, at: Date.now() }));
      return tries;
    } catch (e) {
      return WAITS.length;
    }
  }

  function say(words, button) {
    var root = document.getElementById('root');
    if (!root) return;
    var box = document.createElement('div');
    box.className = 'page px-4 pb-10 text-center text-muted';
    box.style.paddingTop = '20dvh';
    var line = document.createElement('p');
    line.setAttribute('role', 'status');
    line.textContent = words;
    box.append(line);
    if (button) {
      var again = document.createElement('button');
      again.className = 'btn btn-primary';
      again.style.marginTop = '16px';
      again.textContent = button;
      again.addEventListener('click', function () { location.reload(); });
      box.append(again);
    }
    root.replaceChildren(box);
  }

  // What has arrived is kept by the browser. So each time only the missing part has to come.
  function pageAgain() {
    var tries = triesSoFar();
    if (tries >= WAITS.length) return say('The page did not arrive. Your connection may be too weak.', 'Try again');
    say('Weak connection. Trying again…');
    after(tries, function () { location.reload(); });
  }

  window.addEventListener('error', function (event) {
    var lost = event.target;
    if (lost.tagName === 'LINK' && lost.rel === 'stylesheet') styleAgain(lost);
    if (lost.tagName === 'SCRIPT' && lost.type === 'module') pageAgain();
  }, true);
})();
