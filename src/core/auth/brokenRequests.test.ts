import { afterAll, beforeAll, expect, it, vi } from 'vitest';
// @ts-expect-error ESM serverless endpoint without .d.ts
import oauth from '../../../api/auth-oauth.js';
// @ts-expect-error ESM serverless endpoint without .d.ts
import auth from '../../../api/auth.js';
// @ts-expect-error ESM serverless endpoint without .d.ts
import searchModel from '../../../api/search-model.js';

/**
 * Thousands of broken, strange and hostile requests to our own server functions. Whatever arrives, a function
 * answers once, with a reason, tells no secret, and talks only to our own Supabase project. The service
 * behind it is made up and often breaks as well. The numbers come from a fixed start, so that a mistake
 * comes back in the next run.
 */
const read = vi.hoisted(() => ({ texts: vi.fn() }));
vi.mock('../../../local-notifier/search/reader.mjs', () => ({ MODEL: 'gte-base-1', isAwake: () => true, readTexts: read.texts }));

const ROUNDS = 4000;
const SUPABASE = 'https://proj.supabase.co';
const SECRETS = /REFRESH-SECRET|KEY-THAT-STAYS|HIDDEN|private words/;
let seed = 0;
const random = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
function pick<T>(all: readonly T[]): T {
  return all[Math.floor(random() * all.length)]!;
}
const nested = (depth: number): unknown => (depth ? { a: nested(depth - 1) } : 1);

const VALUES: readonly unknown[] = [undefined, null, '', ' ', 0, -1, NaN, true, [], {}, [[]], { length: 9 }, 'a@b.co', 'A@B.CO ',
  "x'; drop table users;--@a.co", '<img src=x onerror=alert(1)>@a.co', '\u0000@a.co', '😀@a.co', 'x'.repeat(100_000), '../../admin',
  '__proto__', { toString: () => 'signin' }, 'a\r\nSet-Cookie: x=1', nested(50), ['a@b.co'], '%00', '\ud800', 'long enough 123', 'google'];
const ORIGINS = ['https://app.example', 'https://app.example', undefined, 'https://evil.example', 'null', '%%%'];
const isForeign = (origin: unknown) => typeof origin === 'string' && origin !== 'https://app.example';

const PERSON = { id: 'u', email: 'a@b.co', email_confirmed_at: '2026-01-01', phone: 'HIDDEN',
  app_metadata: { provider: 'google', providers: ['google'] },
  user_metadata: { username: 'ann', secret: 'HIDDEN' } };
const ANSWERS: readonly unknown[] = [{}, null, [], 'text', 'on', 'off', { access_token: 5 }, PERSON, { msg: 'Invalid login credentials' },
  { error_description: { a: 1 } }, { msg: '<script>' }, { access_token: 'acc', refresh_token: 'REFRESH-SECRET\r\nX: 1', user: PERSON },
  { access_token: 'acc', refresh_token: 'REFRESH-SECRET', expires_in: 3600, user: PERSON }];
const asked: string[] = [];

interface Asked { method?: string; headers: Record<string, string | undefined>; body: unknown }
type Handler = (req: never, res: never) => unknown;

/** The cookie of somebody who has begun to sign in with Google, or a broken one. */
const begun = () => `pg_oauth_pkce=${encodeURIComponent(JSON.stringify({ state: 'the-same', verifier: 'v', provider: 'google',
  issuedAt: Date.now(), ...(random() < 0.2 && { verifier: pick(VALUES.slice(0, 12)) }) }))}; pg_sb_rt=REFRESH-SECRET`;

/** What was wrong with the answer to this request, or nothing. */
async function problems(handler: Handler, req: Asked): Promise<string[]> {
  const found: string[] = [];
  const headers: string[] = [];
  let answers = 0;
  let status = 200;
  let body: unknown;
  const res = {
    setHeader(_name: string, value: unknown) { headers.push(...[value].flat().map(String)); },
    status(code: number) { status = code; return res; },
    json(answer: unknown) { answers += 1; body = answer; },
    end() { answers += 1; }
  };
  const before = asked.length;
  try {
    await handler(req as never, res as never);
  } catch (error) {
    found.push(`threw ${String(error)}`);
  }
  if (answers !== 1) found.push(`${answers} answers`);
  if (!(status >= 200 && status < 600)) found.push(`status ${status}`);
  if (SECRETS.test(JSON.stringify(body ?? null))) found.push('tells a secret');
  if (headers.some((value) => /[\r\n]/.test(value))) found.push('a header is split in two');
  if (status >= 400 && typeof (body as { error?: unknown } | undefined)?.error !== 'string') found.push('gives no reason');
  if (asked.slice(before).some((url) => !url.startsWith(`${SUPABASE}/`))) found.push('talks to somebody else');
  if ((req.method !== 'POST' || isForeign(req.headers.origin)) && asked.length > before) found.push('lets another site in');
  return found;
}

beforeAll(() => {
  vi.stubEnv('VITE_SUPABASE_URL', SUPABASE);
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'KEY-THAT-STAYS');
  read.texts.mockImplementation(async (texts: string[]) => {
    if (random() < 0.1) throw new Error('private words');
    return Buffer.alloc(texts.length * 768);
  });
  vi.stubGlobal('fetch', async (url: unknown) => {
    asked.push(String(url));
    if (random() < 0.08) throw new TypeError('network');
    const answer = pick(ANSWERS);
    const status = pick([200, 200, 200, 400, 401, 402, 403, 409, 422, 429, 500, 502, 540]);
    return { ok: status < 400, status, json: async () => {
      if (random() < 0.05) throw new SyntaxError('html');
      return answer;
    } };
  });
});
afterAll(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const some = (...names: string[]) => Object.fromEntries(names.map((name) => [name, pick(VALUES)]));
const bodies: Record<string, () => unknown> = {
  auth: () => ({ ...some('email', 'password', 'username', 'legacyRefreshToken', 'scope'),
    action: pick(['signin', 'signup', 'resend', 'refresh', 'set-username', 'signout', 'end-link', ' signin ', 'SIGNIN', 'constructor', undefined, {}]) }),
  oauth: () => ({ ...some('provider', 'redirectTo', 'code', 'state'), action: pick(['start', 'exchange', 'START', '__proto__', undefined, []]),
    ...(random() < 0.4 && { code: 'code', state: 'the-same' }),
    ...(random() < 0.4 && { provider: 'google', redirectTo: pick(['https://app.example/auth/callback', 'https://evil.example/auth/callback']) }) }),
  search: () => ({ texts: pick<unknown>([['words'], ['a', 'b'], ['x'.repeat(501)], [''], [5], Array(33).fill('a'), 'words', null, { length: 1 }, [], [nested(5)]]) })
};

it.each(['off', 'ask', 'vault', 'resting', 'closed'])('our model reads nothing when the database says "%s"', async (state) => {
  read.texts.mockClear();
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(state));
  const json = vi.fn();
  const res = { setHeader: vi.fn(), status: () => res, json };
  await (searchModel as Handler)({ method: 'POST', headers: { host: 'app.example', authorization: 'Bearer token' }, body: { texts: ['words'] } } as never, res as never);
  expect(json).toHaveBeenCalledExactlyOnceWith({ state });
  expect(read.texts).not.toHaveBeenCalled();
});

it.each([['auth', auth], ['oauth', oauth], ['search', searchModel]] as [string, Handler][])(
  'survives whatever is sent to %s', async (name, handler) => {
    seed = 7;
    const wrong = new Map<string, unknown>();
    const statuses = new Set<number>();
    for (let round = 0; round < ROUNDS; round += 1) {
      const body = pick([bodies[name]!, bodies[name]!, bodies[name]!, () => pick(VALUES), () => '{"broken', () => JSON.stringify(bodies[name]!())])();
      const req: Asked = {
        method: pick(['POST', 'POST', 'POST', 'POST', 'GET', 'PUT', undefined]),
        // Another address each time: how often one address may ask is tested elsewhere.
        headers: { host: 'app.example', origin: pick(ORIGINS), 'x-forwarded-for': `10.0.${round >> 8}.${round & 255}`,
          'x-real-ip': `10.0.${round >> 8}.${round & 255}`,
          'x-forwarded-proto': 'https',
          cookie: pick([begun(), begun(), undefined, '', 'a', '=;=;', '%', 'x=%E0%A4%A', `__Host-refresh=${'y'.repeat(5000)}`]),
          authorization: pick([undefined, 'Bearer token', 'Bearer token', 'Bearer', 'Basic x', 'Bearer a b']) },
        body
      };
      for (const problem of await problems((given, res) => handler(given, {
        ...(res as object), status(code: number) { statuses.add(code); return (res as { status(c: number): unknown }).status(code); }
      } as never), req)) wrong.set(problem, req);
    }
    expect([...wrong]).toEqual([]);
    // Otherwise everything was refused at the door, and nothing behind it was tried.
    expect(statuses).toContain(200);
    expect([...statuses].filter((status) => status >= 400).length).toBeGreaterThan(3);
  });
