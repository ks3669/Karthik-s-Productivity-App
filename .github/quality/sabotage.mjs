import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

// Do the tests notice when something breaks? This breaks one line at a time, in a copy, and runs the tests that
// guard it. `node sabotage.mjs` breaks the lines below, on which somebody's work or privacy depends: each one
// has to be noticed. `node sabotage.mjs 40` also breaks 40 others by chance and lists what nobody noticed. Not all
// of those are gaps, because some changes make no difference, so the list is there to read.

const STORAGE = ['src/core/storage'];
const SIGN_IN = ['src/core/auth'];
const SEARCH = ['src/core/search'];
/** What it protects, the file, the line or lines as they are, the broken ones, and the tests. */
const GUARDS = [
  ['Nothing is sent again after somebody else has signed in', 'src/core/storage/workspaceTransfer.ts',
    'if (getActiveUserScopeId() !== uid || !mayGoOn()) return null;', 'if (!mayGoOn()) return null;', STORAGE],
  ['Nothing is sent after the vault was locked', 'src/core/storage/cloudPush.ts', 'if (!mayGoOn()) throw new PushError();', '', STORAGE],
  ['With a vault, work is encrypted before it is sent', 'src/core/storage/cloudPush.ts',
    'if (vault && PRIVATE_KEYS.has(key)) sealed', 'if (vault && !key) sealed', STORAGE],
  ['A save names the version it was made from', 'src/core/storage/cloudPush.ts',
    '`&updated_at=eq.${encodeURIComponent(version)}`', "''", STORAGE],
  // Two places ask this, one after the other, so only without both of them something goes wrong.
  ['A download for one person never lands with another', 'src/core/storage/localStore.ts',
    ['migrationUser !== userId && getActiveUserScopeId() === userId;', 'const current = () => getActiveUserScopeId() === userId && '],
    ['migrationUser !== userId;', 'const current = () => '], STORAGE],
  ['A signal for the person before brings nothing for the next one', 'src/core/storage/otherDevices.ts',
    'if (getActiveUserScopeId() !== uid) {', 'if (!uid) {', ['src/core/storage/otherDevices.test.ts']],
  ['Nobody listens any more after signing out', 'src/core/storage/otherDevices.ts', '    isOver = true;\n', '', ['src/core/storage/otherDevices.test.ts']],
  ['Nobody reads what the person before had in memory', 'src/core/storage/accountMemory.ts',
    'return uid === owner ? values.get(base) : undefined;', 'return values.get(base);', STORAGE],
  ['The memory is emptied for the next person', 'src/core/storage/accountMemory.ts', 'if (uid !== owner) values.clear();', '', STORAGE],
  ['A slower tab does not undo what another one has saved', 'src/core/storage/deviceLists.ts', 'ours.map(stillLeft(names, stored)).reduce(', 'ours.reduce(', STORAGE],
  ['Nobody saves the work of a tab that is still open', 'src/core/storage/deviceLists.ts', "return 'marks' in step && step.marks.some", "return 'nothing' in step && step.marks.some", STORAGE],
  ['The work of a closed tab stays when another one saves right then', 'src/core/storage/deviceLists.ts', 
    'if (next.items && marksOn(names.items).every(isDone))', 'if (next.items)', STORAGE],
  ['A tab leaves the marks of the others alone', 'src/core/storage/deviceLists.ts', '[...othersOn(names[part]), ', '[', STORAGE],
  ['Something changed elsewhere is not deleted', 'src/core/storage/mergeChange.ts',
    'return unchanged(old, theirs) || (old?.part === theirs?.part && !isNewer(theirs?.item, old?.item));', 'return true;', STORAGE],
  ['A vault locked in one tab is locked in all', 'src/core/crypto/e2eeSession.ts',
    'if (event.key !== lockSignal && event.key !== marker + uid) return;', 'if (event.key !== marker + uid) return;', ['src/core/crypto']],
  ['Our model reads only after a yes', 'src/core/search/serverSearch.ts', "getServerSearchState(uid) === 'on'", 'true', SEARCH],
  ['Our model never reads with a vault', 'src/core/search/serverSearch.ts',
    "(vault.status === 'locked' || vault.status === 'unlocked')", "vault.status === 'locked'", SEARCH],
  ['The server asks the database before it reads', 'api/search-model.js', "if (state !== 'on') {", 'if (!state) {', [...SEARCH, ...SIGN_IN]],
  ['Another site cannot sign somebody in', 'api/auth.js', 'if (!isSameOriginRequest(req)) {', 'if (!req) {', SIGN_IN],
  ['Another site cannot start signing in with Google', 'api/auth-oauth.js', 'if (!isSameOriginRequest(req)) {', 'if (!req) {', SIGN_IN],
  ['Another site cannot use our model', 'api/search-model.js', 'if (!isSameOriginRequest(req)) return', 'if (!req) return', [...SEARCH, ...SIGN_IN]],
  ['Whoever comes back from Google is who went there', 'api/auth-oauth.js',
    'if (!pkce || !timingSafeEqualStrings(pkce.state, state)) {', 'if (!pkce) {', SIGN_IN],
  ['Only a confirmed address signs in with Google', 'api/auth-oauth.js', 'if (!isVerifiedOAuthUser(data.user, pkce.provider)) {', 'if (!data.user) {', SIGN_IN],
  ['A note cannot bring a script', 'src/core/security/sanitizeHtml.ts', 'return DOMPurify.sanitize(rawHtml, SAFE_RICH_HTML_CONFIG);', 'return rawHtml;',
    ['src/core/security', 'src/features/notes/utils']],
  ['A new version waits for half a sentence', 'src/app/newVersion.ts', 'if (!isQuiet || wouldLoseSomething()) return;', 'if (!isQuiet) return;', ['src/app/newVersion.test.ts']]
];

const SWAPS = [[' === ', ' !== '], [' !== ', ' === '], [' && ', ' || '], [' || ', ' && '], [' > ', ' >= '], [' < ', ' <= '],
  ['return false', 'return true'], ['return true', 'return false'], [' + 1', ' - 1'], ['Math.max(', 'Math.min(']];
const BY_CHANCE = [
  ['src/domain/reminders', ['src/domain/reminders']], ['src/core/storage', STORAGE], ['src/core/crypto', ['src/core/crypto', ...STORAGE]],
  ['src/core/auth', SIGN_IN], ['src/core/contributions', ['src/core/contributions']], ['src/core/search', SEARCH], ['api', [...SIGN_IN, ...SEARCH]]
];

const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
/** Other lines than last time, but the same ones again for the same number. */
function byChance(count) {
  let state = Number(process.env.FIRST_RUN) || 1;
  const roll = most => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * most);
  };
  return Array.from({ length: count }, () => {
    const [folder, tests] = BY_CHANCE[roll(BY_CHANCE.length)];
    const code = files.filter(file => file.startsWith(`${folder}/`) && /\.(ts|js)$/.test(file) && !/\.test\.|pretend|\.d\.ts/.test(file));
    const all = [];
    while (!all.length) {
      const file = code[roll(code.length)];
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        if (/^\s*(\/\/|\*|\/\*|import |export type|type |interface )/.test(line)) return;
        for (const [from, to] of SWAPS) if (line.includes(from)) all.push([`${file}:${i + 1} "${from.trim()}" as "${to.trim()}" in ${line.trim().slice(0, 100)}`, file, i, line.replace(from, to), tests]);
      });
    }
    return all[roll(all.length)];
  });
}

const home = mkdtempSync(join(tmpdir(), 'sabotage-'));
function makeCopy(name) {
  const folder = join(home, name);
  for (const file of files) {
    mkdirSync(join(folder, dirname(file)), { recursive: true });
    cpSync(file, join(folder, file));
  }
  symlinkSync(resolve('node_modules'), join(folder, 'node_modules'));
  // The packages lie outside the copy, and Vite does not hand out such files unless it is told to.
  writeFileSync(join(folder, 'sabotage.config.ts'), `import { mergeConfig } from 'vitest/config';
import own from './vitest.config';
export default (at) => mergeConfig(own(at), { server: { fs: { strict: false } } });`);
  return folder;
}
/**
 * Whether these tests pass in this copy. A broken line can also make a loop that never ends. Nothing inside the test
 * program can stop that one, so everything it has started is stopped from here, and it counts as noticed.
 */
const LONGEST = 3 * 60_000;
const pass = (folder, tests, stdio = 'ignore') => new Promise(done => {
  const run = spawn('npx', ['vitest', 'run', '--config', 'sabotage.config.ts', ...tests, '--bail', '1', '--maxWorkers=2'], { cwd: folder, stdio, detached: true });
  const stop = setTimeout(() => process.kill(-run.pid, 'SIGKILL'), LONGEST);
  run.on('exit', code => {
    clearTimeout(stop);
    done(code === 0);
  });
});

const escaped = [];
const jobs = [...GUARDS.map(([name, file, from, to, tests]) => {
  const broken = [to].flat();
  const text = [from].flat().reduce((code, line, i) => {
    const [before, ...after] = code.split(line);
    if (after.length !== 1) throw new Error(`${file} does not have this line exactly once any more: ${line}`);
    return before + broken[i] + after[0];
  }, readFileSync(file, 'utf8'));
  return { name, file, text, tests, isGuard: true };
}), ...byChance(Number(process.argv[2]) || 0).map(([name, file, at, line, tests]) =>
  ({ name, file, text: readFileSync(file, 'utf8').split('\n').with(at, line).join('\n'), tests }))];
const count = jobs.length;
try {
  const copies = ['one', 'two', 'three'].map(makeCopy);
  // Otherwise everything would look as if it was noticed.
  const whole = [...new Set(jobs.flatMap(({ tests }) => tests))];
  if (!await pass(copies[0], whole, 'inherit')) throw new Error('The tests fail before anything is broken');
  await Promise.all(copies.map(async folder => {
    while (jobs.length) {
      const { name, file, text, tests, isGuard } = jobs.shift();
      const path = join(folder, file);
      const was = readFileSync(path);
      writeFileSync(path, text);
      if (await pass(folder, tests)) escaped.push({ name, isGuard });
      writeFileSync(path, was);
    }
  }));
} finally {
  rmSync(home, { recursive: true, force: true });
}
const [guards, others] = [true, false].map(kind => escaped.filter(({ isGuard }) => !!isGuard === kind).map(({ name }) => `- ${name}`));
const words = [`Broken on purpose: ${count}. Noticed: ${count - escaped.length}.`,
  ...(guards.length ? ['', 'NOBODY NOTICED, and work or privacy depends on it:', ...guards] : []),
  ...(others.length ? ['', 'By chance, and nobody noticed. Some of these make no difference:', ...others] : [])].join('\n');
console.log(words);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${words}\n`);
process.exitCode = guards.length ? 1 : 0;
