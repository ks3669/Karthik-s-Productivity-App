// An experiment. In Firefox, checkReview fails now and then after a double click. What does the page say then?
import { execFileSync, execSync, spawn } from 'node:child_process';
import { readFileSync, symlinkSync, writeFileSync } from 'node:fs';
const VERSIONS = { live: '56292afd0823', main: '4f6f70d' };
const run = (what, args, cwd = '.', env = {}) => execFileSync(what, args, { cwd, stdio: 'pipe', env: { ...process.env, ...env }, maxBuffer: 1e9 }).toString();
run('git', ['fetch', '--unshallow', 'origin', '+refs/heads/*:refs/remotes/origin/*']);
run('.github/quality/node_modules/.bin/playwright', ['install', '--with-deps', 'firefox']);
for (const [name, commit] of Object.entries(VERSIONS)) {
  run('git', ['worktree', 'add', '--detach', '../' + name, commit]);
  symlinkSync(process.cwd() + '/node_modules', '../' + name + '/node_modules');
  symlinkSync(process.cwd() + '/.github/quality/node_modules', '../' + name + '/.github/quality/node_modules');
  run('npm', ['run', 'build'], '../' + name, { VITE_SUPABASE_URL: 'https://mock.supabase.co', VITE_SUPABASE_ANON_KEY: 'synthetic' });
  const file = '../' + name + '/.github/quality/review.mjs', text = readFileSync(file, 'utf8');
  const press = "  await button('Add reminder: Pay the plumber').dblclick();\n  await toast('Added for Tuesday, 9:00 AM');\n";
  if (!text.includes(press)) throw new Error('The test has changed');
  writeFileSync(file, text.replace(press, `  await page.evaluate(() => {
    const all = window.__said = []; const note = (...what) => all.push([Math.round(performance.now()), ...what]);
    addEventListener('click', e => note('click', e.detail, Math.round(e.timeStamp), e.target.closest('button')?.getAttribute('aria-label') ?? e.target.className), true);
    new MutationObserver(() => { const now = document.querySelector('.said-words')?.textContent ?? ''; if (all.at(-1)?.[2] !== now) note('said', now); }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
` + press.replace("AM');\n", "AM').catch(async error => { console.log('SAID', JSON.stringify(await page.evaluate(() => window.__said))); throw error; });\n  console.log('GOOD', JSON.stringify(await page.evaluate(() => window.__said.filter(one => one[1] === 'click'))));\n")));
}
const seen = Object.fromEntries(Object.keys(VERSIONS).map(name => [name, { times: 0, red: 0, gaps: [] }]));
const once = name => new Promise(resolve => {
  let said = '';
  const child = spawn('node', ['.github/quality/browser.mjs', 'checkReview', 'checkFocusCard', 'checkSprint', 'checkDoNow'], { cwd: '../' + name, env: { ...process.env, BROWSER: 'firefox' }, detached: true });
  const stop = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* It has ended by itself. */ } };
  const late = setTimeout(stop, 90_000);
  for (const stream of [child.stdout, child.stderr]) stream.on('data', part => { said += part; if (/FAILED checkReview|\nGOOD |Doubles: asked/.test(said)) setTimeout(stop, 700); });
  child.on('close', () => {
    clearTimeout(late); const one = seen[name]; one.times += 1;
    const good = said.match(/GOOD (.*)/); if (good) { const clicks = JSON.parse(good[1]); one.gaps.push(clicks.length > 1 ? clicks[1][0] - clicks[0][0] : -1); }
    if (said.includes('FAILED checkReview')) { one.red += 1; console.log('RESULT RED', name, said.match(/FAILED checkReview.*/)?.[0].slice(0, 200), said.match(/SAID .*/)?.[0].slice(0, 900) ?? said.match(/review\.mjs:\d+/)?.[0]); }
    setTimeout(resolve, 300);
  });
});
// Two busy neighbours, so that the machine is as slow as on a bad day.
for (let i = 0; i < 2; i += 1) spawn('node', ['-e', 'for (;;);'], { stdio: 'ignore' }).unref();
const until = Date.now() + 9 * 60_000, names = Object.keys(VERSIONS);
for (let round = 0; Date.now() < until; round += 1) await once(names[round % names.length]);
for (const [name, one] of Object.entries(seen)) console.log('RESULT', name, one.times + ' times, red ' + one.red + ', ms between the two clicks ' + one.gaps.sort((a, b) => b - a).join(' '));
process.exit(0);
