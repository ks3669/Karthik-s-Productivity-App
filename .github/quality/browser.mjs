// An experiment. How long does the one click wait that fails now and then? After a cold start, three versions in turn.
import { execFileSync, execSync, spawn } from 'node:child_process';
import { readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
const HERE = 'a61c19f3d1ae2c1f97d4484795a27790f83bfb95';
const no = what => what + '{display:none!important}';
// A version is a commit, and what is written behind its styles. `warm` runs the real tests as they are, with Home drawn once before.
const VERSIONS = { old: ['56292afd0823'], new: ['d60eda0'], here: [HERE], warm: [HERE, ' '], cold: [HERE, ' '], 'no sea': [HERE, no('.sea')], 'no box': [HERE, '*{box-shadow:none!important}'] };
const run = (what, args, cwd = '.', env = {}) => execFileSync(what, args, { cwd, stdio: 'pipe', env: { ...process.env, ...env }, maxBuffer: 1e9 }).toString();
run('git', ['fetch', '--unshallow', 'origin', '+refs/heads/*:refs/remotes/origin/*']);
run('.github/quality/node_modules/.bin/playwright', ['install', '--with-deps', 'webkit']);
for (const [name, [commit, css]] of Object.entries(VERSIONS)) {
  run('git', ['worktree', 'add', '--detach', '../' + name, commit]);
  symlinkSync(process.cwd() + '/node_modules', '../' + name + '/node_modules');
  symlinkSync(process.cwd() + '/.github/quality/node_modules', '../' + name + '/.github/quality/node_modules');
  if (css) {
    run('cp', ['-R', '../here/dist', '../' + name + '/dist']);
    const file = '../' + name + '/dist/assets/' + readdirSync('../' + name + '/dist/assets').find(one => /^Sea-.*css$/.test(one));
    writeFileSync(file, readFileSync(file, 'utf8') + css);
  } else run('npm', ['run', 'build'], '../' + name, { VITE_SUPABASE_URL: 'https://mock.supabase.co', VITE_SUPABASE_ANON_KEY: 'synthetic' });
  if (name === 'warm') writeFileSync('../warm/.github/quality/browser.mjs', run('git', ['show', 'origin/test/first-drawing:.github/quality/browser.mjs']));
  if (['warm', 'cold'].includes(name)) continue;
  const file = '../' + name + '/.github/quality/newVersion.mjs';
  const text = readFileSync(file, 'utf8');
  const click = "await page.getByRole('button', { name: 'Settings' }).filter({ visible: true }).first().click();\n  await failed;";
  if (!text.includes(click) || !text.includes('context.setDefaultTimeout(10_000);')) throw new Error('The test has changed');
  writeFileSync(file, text.replaceAll('context.setDefaultTimeout(10_000);', 'context.setDefaultTimeout(40_000);')
    .replace(click, "const from = Date.now();\n  " + click.replace('.click();', ".click().catch(error => console.log('CLICKFAILED', error.message));").replace('  await failed;', "  console.log('CLICK', Date.now() - from);\n  await failed;\n  console.log('ANSWER', Date.now() - from);")));
}
console.log('MACHINE', execSync('nproc; grep -m1 "model name" /proc/cpuinfo').toString().replace(/\s+/g, ' '));
const seen = Object.fromEntries(Object.keys(VERSIONS).map(name => [name, []]));
const once = name => new Promise(resolve => {
  // Everything a browser has prepared and kept goes, so that each time is the first time.
  execSync('rm -rf ~/.cache/mesa_shader_cache* ~/.cache/webkit* ~/.cache/WebKit* ~/.cache/wpe* ~/.cache/gstreamer*; sync; echo 3 | sudo tee /proc/sys/vm/drop_caches');
  let said = '';
  const child = spawn('node', ['.github/quality/browser.mjs', 'checkNewVersion', 'checkTwoDevices', 'checkTwoTabs'], { cwd: '../' + name, env: { ...process.env, BROWSER: 'webkit' }, detached: true });
  const stop = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* It has ended by itself. */ } };
  const late = setTimeout(stop, 55_000);
  for (const stream of [child.stdout, child.stderr]) stream.on('data', part => { said += part; if (/ANSWER \d+/.test(said)) stop(); });
  child.on('close', code => {
    clearTimeout(late);
    if (['warm', 'cold'].includes(name)) {
      seen[name].push([code ? 1 : 0, Number(said.match(/first time after ([\d.]+)/)?.[1] ?? NaN)]);
      if (code) console.log('RESULT RED', name, said.replace(/\s+/g, ' ').slice(0, 350));
      return setTimeout(resolve, 300);
    }
    const [click, answer] = ['CLICK', 'ANSWER'].map(what => Number(said.match(new RegExp(what + ' (\\d+)'))?.[1] ?? NaN));
    seen[name].push([click, answer]);
    if (!(answer < 30_000)) console.log('RESULT no answer', name, click, answer, said.replace(/\s+/g, ' ').slice(0, 300));
    if (seen[name].length === 1) console.log('KEPT', name, execSync('du -sh ~/.cache/* 2>/dev/null').toString().replace(/\s+/g, ' '));
    setTimeout(resolve, 300);
  });
});
const until = Date.now() + 8 * 60_000;
const names = Object.keys(VERSIONS);
for (let round = Math.floor(Math.random() * names.length); Date.now() < until; round += 3) for (let i = 0; i < names.length && Date.now() < until; i += 1) await once(names[(round + i) % names.length]);
for (const [name, all] of Object.entries(seen)) {
  if (['warm', 'cold'].includes(name)) { console.log('RESULT real tests,', name, all.length + ' times, red ' + all.filter(([red]) => red).length + ', first drawing ' + all.map(one => one[1]).join(' ')); continue; }
  const say = at => { const list = all.map(one => one[at]).filter(Number.isFinite).sort((a, b) => a - b); return 'middle ' + list[list.length >> 1] + ' ms, slowest ' + list.slice(-3).join(' ') + ' ms'; };
  console.log('RESULT', name.padEnd(15), all.length + ' times, click ' + say(0) + ', answer ' + say(1) + ', without an answer ' + all.filter(one => !Number.isFinite(one[1])).length);
}
