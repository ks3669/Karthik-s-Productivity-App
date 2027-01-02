// @vitest-environment node
import http from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { takeOneLook } from './ceiling.mjs';

/** A small made-up database server on this computer. It answers as PostgREST does: the text in JSON. */
let database;
let address;
let arrived;
let answerWith;
const says = (body, status = 200, type = 'application/json') => (_, res) => { res.writeHead(status, { 'content-type': type }).end(body); };

beforeEach(async () => {
  arrived = [];
  answerWith = says('"on"');
  database = http.createServer((req, res) => {
    let body = '';
    req.on('data', (piece) => { body += piece; });
    req.on('end', () => {
      arrived.push({ method: req.method, url: req.url, apikey: req.headers.apikey, authorization: req.headers.authorization, body });
      answerWith(req, res);
    });
  });
  await new Promise((done) => { database.listen(0, '127.0.0.1', done); });
  address = `http://127.0.0.1:${database.address().port}`;
  vi.stubEnv('VITE_SUPABASE_URL', address);
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public-key');
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  database.closeAllConnections();
  await new Promise((done) => { database.close(done); });
});

describe('the count of looks in the database', () => {
  it.each(['on', 'resting', 'closed'])('passes on %s', async (state) => {
    answerWith = says(JSON.stringify(state));
    expect(await takeOneLook()).toBe(state);
    expect(arrived).toEqual([{ method: 'POST', url: '/rest/v1/rpc/price_check_take', apikey: 'public-key', authorization: 'Bearer public-key', body: '{}' }]);
  });

  it.each(['/', '/rest/v1', '/rest/v1/'])('finds the database when its address ends with %s', async (end) => {
    vi.stubEnv('VITE_SUPABASE_URL', ` ${address}${end} `);
    expect(await takeOneLook()).toBe('on');
    expect(arrived[0].url).toBe('/rest/v1/rpc/price_check_take');
  });

  it('says nothing about what somebody hands it', async () => {
    expect(await takeOneLook('Tunehaven', { site: 'tunehaven.example' })).toBe('on');
    expect(JSON.stringify(arrived)).not.toMatch(/tunehaven/i);
  });

  it.each([
    ['another word', '"yes"'], ['capital letters', '"ON"'], ['a space more', '"on "'], ['a list', '["on"]'], ['an object', '{"state":"on"}'],
    ['a yes of another kind', 'true'], ['null', 'null'], ['a number', '1'], ['nothing', ''], ['no JSON', 'on'], ['a page', '<html>on</html>'],
    ['a name that every object has', '"constructor"']
  ])('fails on %s', async (_, body) => {
    answerWith = says(body);
    expect(await takeOneLook()).toBe('failed');
  });

  // 404 is what comes before the SQL has run, and 401 after somebody has changed the key.
  it.each([201, 202, 204, 400, 401, 403, 404, 429, 500, 503, 540])('fails on the status %i, whatever stands in it', async (status) => {
    answerWith = says(status === 204 ? undefined : '"on"', status);
    expect(await takeOneLook()).toBe('failed');
    expect(arrived).toHaveLength(1);
  });

  it.each([301, 302, 303, 307, 308])('does not carry the key to another address on %i', async (status) => {
    answerWith = (req, res) => (req.url === '/elsewhere' ? says('"on"')(req, res) : res.writeHead(status, { location: '/elsewhere' }).end());
    expect(await takeOneLook()).toBe('failed');
    expect(arrived.map(({ url }) => url)).toEqual(['/rest/v1/rpc/price_check_take']);
  });

  it.each([['says nothing', () => {}], ['stops in the middle', (_, res) => { res.writeHead(200, { 'content-type': 'application/json' }).write('"o'); }]])('waits 3 seconds for a database that %s', async (_, silence) => {
    const patience = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(patience.signal);
    const asked = new Promise((done) => { answerWith = (req, res) => { silence(req, res); done(); }; });
    const answer = takeOneLook();
    await asked;
    expect(timeout.mock.calls).toEqual([[3000]]);
    patience.abort();
    expect(await answer).toBe('failed');
  });

  it('fails when the connection breaks, and when nobody is there', async () => {
    answerWith = (req) => { req.socket.destroy(); };
    expect(await takeOneLook()).toBe('failed');
    vi.stubEnv('VITE_SUPABASE_URL', 'http://127.0.0.1:1');
    expect(await takeOneLook()).toBe('failed');
  });

  it.each([
    ['address', 'VITE_SUPABASE_URL', ''], ['address', 'VITE_SUPABASE_URL', undefined], ['readable address', 'VITE_SUPABASE_URL', 'not an address'],
    ['key', 'VITE_SUPABASE_ANON_KEY', ''], ['key', 'VITE_SUPABASE_ANON_KEY', '  '], ['key', 'VITE_SUPABASE_ANON_KEY', undefined], ['usable key', 'VITE_SUPABASE_ANON_KEY', 'two\nlines']
  ])('fails without a(n) %s (%s is %j)', async (_, name, value) => {
    vi.stubEnv(name, value);
    expect(await takeOneLook()).toBe('failed');
    expect(arrived).toEqual([]);
  });
});
