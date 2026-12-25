// Runs before everything else. A link from one of our mails opens the page with an answer behind the "#".
// Nobody here needs it, so it leaves the address and the history at once. Only one word stays for the
// sign-in window: the address is confirmed, the link was too old or used, or it failed for another reason.
(function () {
  // Our own pages are only a name there, like "#notes". The way back from Google has its own answer.
  if (location.hash.indexOf('=') < 0 || location.pathname === '/auth/callback') return;
  var said = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname + location.search);
  var word = said.get('error_code') === 'otp_expired' ? 'old'
    : said.has('error') || said.has('error_code') ? 'failed'
    : said.has('access_token') && said.get('type') === 'signup' ? 'confirmed'
    : '';
  if (word) document.documentElement.setAttribute('data-mail-link', word);
  // The link has opened a session as well. Nobody signs in with it, so our server ends it at once.
  var key = said.get('access_token');
  if (key) fetch('/api/auth', {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: '{"action":"end-link"}'
  }).catch(function () {});
})();
