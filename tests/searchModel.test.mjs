import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const reader = vi.hoisted(() => ({ MODEL: 'test-model', isAwake: vi.fn(), readTexts: vi.fn() }));
vi.mock('../local-notifier/search/reader.mjs', () => reader);

const { default: handler } = await import('../api/search-model.js');

const url = 'https://project.supabase.co';
const answer = (state, status = 200) => new Response(JSON.stringify(state), { status });

async function send(body, { method = 'POST', headers = {} } = {}) {
  const seen = { headers: {} };
  const res = {
    setHeader: (name, value) => { seen.headers[name] = value; },
    status: (status) => { seen.status = status; return res; },
    json: (json) => { seen.body = json; }
  };
  await handler({ method, body, headers: { host: 'app.example', origin: 'https://app.example', authorization: 'Bearer token-1', ...headers } }, res);
  return seen;
}

describe('the server that reads for smart search', () => {
  let database;
  const logs = ['log', 'info', 'warn', 'error', 'debug'];
  beforeEach(() => {
    vi.stubEnv('VITE_SUPABASE_URL', url + '/rest/v1/');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-key');
    database = vi.fn(async () => answer('on'));
    vi.stubGlobal('fetch', database);
    reader.isAwake.mockReset().mockReturnValue(true);
    reader.readTexts.mockReset().mockImplementation(async (texts) => Buffer.from(texts.map((text) => text.length)));
    logs.forEach((name) => vi.spyOn(console, name));
  });
  afterEach(() => {
    // Whatever happened, no request may leave a trace in the server's log.
    logs.forEach((name) => expect(console[name]).not.toHaveBeenCalled());
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('asks the database first, reads after a yes and passes nothing on', async () => {
    database.mockImplementation(async () => {
      expect(reader.readTexts).not.toHaveBeenCalled();
      return answer('on');
    });
    const seen = await send({ texts: ['check teeth', 'Buy milk'] });
    expect(seen).toMatchObject({ status: 200, body: { state: 'on', model: 'test-model', codes: Buffer.from([11, 8]).toString('base64') } });
    expect(seen.headers['Cache-Control']).toBe('no-store');
    // The only request it makes is this one, and that carries amounts instead of words.
    expect(database).toHaveBeenCalledTimes(1);
    const [address, request] = database.mock.calls[0];
    expect(address).toBe(url + '/rest/v1/rpc/smart_search_spend');
    expect(request.headers).toMatchObject({ apikey: 'public-key', Authorization: 'Bearer token-1' });
    expect(JSON.parse(request.body)).toEqual({ texts: 2, letters: 19, woke: false });
  });

  it.each(['ask', 'off', 'vault', 'closed', 'resting', 'unavailable', 'too_much'])('reads nothing when the database says %s', async (state) => {
    database.mockResolvedValue(answer(state));
    expect(await send({ texts: ['check teeth'] })).toMatchObject({ status: 200, body: { state } });
    expect(reader.readTexts).not.toHaveBeenCalled();
  });

  it('counts waking up, and signs and other scripts at the time they really take', async () => {
    reader.isAwake.mockReturnValue(false);
    await send({ texts: [] });
    await send(JSON.stringify({ texts: ['日本語 ok', '😀'.repeat(250), 'a/b'] }));
    expect(database.mock.calls.map(([, request]) => JSON.parse(request.body))).toEqual([
      { texts: 0, letters: 0, woke: true },
      { texts: 3, letters: 6 + 9 + 1000 + 3 + 3, woke: true }
    ]);
  });

  it('refuses anything else before asking the database', async () => {
    const texts = ['check teeth'];
    expect((await send({ texts }, { method: 'GET' })).status).toBe(405);
    expect((await send({ texts }, { headers: { origin: 'https://elsewhere.example' } })).status).toBe(403);
    expect((await send({ texts }, { headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403);
    expect((await send({ texts }, { headers: { authorization: undefined } })).status).toBe(401);
    expect((await send({ texts }, { headers: { authorization: 'Bearer ' } })).status).toBe(401);
    for (const body of [undefined, null, '{', {}, { texts: 'check' }, { texts: [1] }, { texts: [' '] },
      { texts: ['a'.repeat(501)] }, { texts: Array(33).fill('a') }]) {
      expect((await send(body)).status, JSON.stringify(body)).toBe(400);
    }
    vi.stubEnv('VITE_SUPABASE_URL', '');
    expect((await send({ texts })).status).toBe(503);
    expect(database).not.toHaveBeenCalled();
    expect(reader.readTexts).not.toHaveBeenCalled();
  });

  it('reads nothing when the sign-in has ended or the database does not answer', async () => {
    database.mockResolvedValueOnce(answer({ message: 'JWT expired' }, 401));
    expect((await send({ texts: ['a'] })).status).toBe(401);
    database.mockResolvedValueOnce(answer({ message: 'no function' }, 404));
    expect((await send({ texts: ['a'] })).status).toBe(503);
    database.mockRejectedValueOnce(new Error('offline'));
    expect((await send({ texts: ['a'] })).status).toBe(500);
    expect(reader.readTexts).not.toHaveBeenCalled();
  });

  it('gives no details when the model fails', async () => {
    reader.readTexts.mockRejectedValue(new Error('check teeth'));
    expect(await send({ texts: ['check teeth'] })).toMatchObject({ status: 500, body: { error: 'Internal server error' } });
  });
});
