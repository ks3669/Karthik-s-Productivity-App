// An experiment. Runs the walk that fails now and then, with its two neighbours, again and again, on three versions in turn.
import { execFileSync, spawn } from 'node:child_process';
import { symlinkSync } from 'node:fs';
const VERSIONS = { old: '56292afd0823', new: 'd60eda0', lighter: '0630b32c11337f0d9b01e27b0530d4902acbbd15' };
const run = (what, args, cwd = '.', env = {}) => execFileSync(what, args, { cwd, stdio: 'pipe', env: { ...process.env, ...env }, maxBuffer: 1e9 }).toString();
run('git', ['fetch', '--unshallow', 'origin', '+refs/heads/*:refs/remotes/origin/*']);
run('.github/quality/node_modules/.bin/playwright', ['install', '--with-deps', 'webkit']);
for (const [name, commit] of Object.entries(VERSIONS)) {
  run('git', ['worktree', 'add', '--detach', '../' + name, commit]);
  symlinkSync(process.cwd() + '/node_modules', '../' + name + '/node_modules');
  symlinkSync(process.cwd() + '/.github/quality/node_modules', '../' + name + '/.github/quality/node_modules');
  run('npm', ['run', 'build'], '../' + name, { VITE_SUPABASE_URL: 'https://mock.supabase.co', VITE_SUPABASE_ANON_KEY: 'synthetic' });
}
const once = name => new Promise(resolve => {
  const start = Date.now();
  let said = '';
  const child = spawn('node', ['.github/quality/browser.mjs', 'checkNewVersion', 'checkTwoDevices', 'checkTwoTabs'], { cwd: '../' + name, env: { ...process.env, BROWSER: 'webkit' } });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', part => { said += part; });
  child.on('close', code => {
    console.log('RESULT', name.padEnd(8), code ? 'RED  ' : 'green', Math.round((Date.now() - start) / 1000) + ' s', (said.match(/check\w+ \d+ s/g) ?? []).join(', '), code ? said.split('\n').filter(line => /FAILED|Timeout|Error:|check\w+ \(/.test(line)).slice(0, 4).join(' | ').slice(0, 400) : '');
    resolve();
  });
});
const until = Date.now() + 8 * 60_000;
for (let round = 0; Date.now() < until && round < 12; round += 1) for (const name of Object.keys(VERSIONS)) await once(name);
