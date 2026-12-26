import { EventEmitter } from 'node:events';
import { beforeEach, expect, it, vi } from 'vitest';

// Exercise the registered HTTP handler without opening a port, reading a real workspace or notifying macOS.
const { createServer, vault } = vi.hoisted(() => ({
  createServer: vi.fn(() => ({ listen: vi.fn() })),
  vault: {
    getSession: vi.fn(), signUp: vi.fn(), signIn: vi.fn(), signOut: vi.fn(),
    readUserWorkspace: vi.fn(), writeUserWorkspace: vi.fn()
  }
}));
vi.mock('node:http', () => ({ default: { createServer } }));
vi.mock('node:fs', () => ({ default: { mkdirSync: vi.fn(), existsSync: () => false } }));
vi.mock('./authVault.mjs', () => ({ createLocalAuthVault: () => vault }));
import './server.mjs';

const [[handle]] = createServer.mock.calls;

beforeEach(() => {
  for (const method of Object.values(vault)) method.mockReset();
});

async function send(method, url, body = '{}', origin = 'http://localhost:8765') {
  const req = Object.assign(new EventEmitter(), {
    method, url, headers: { host: 'localhost:8765', origin, cookie: 'pg_local_session=example' }
  });
  const result = {};
  const response = handle(req, {
    writeHead(status, headers) { Object.assign(result, { status, headers }); },
    end(json) { result.body = JSON.parse(json); }
  });
  req.emit('data', body);
  req.emit('end');
  await response;
  return result;
}

it.each(['GET', 'PUT'])('checks the origin and session before workspace %s', async method => {
  expect((await send(method, '/api/workspace', '{}', 'https://other.invalid')).status).toBe(403);
  expect(vault.getSession).not.toHaveBeenCalled();
  expect((await send(method, '/api/workspace')).status).toBe(401);
  expect(vault.getSession).toHaveBeenCalledWith('example');
  expect(vault.readUserWorkspace).not.toHaveBeenCalled();
  expect(vault.writeUserWorkspace).not.toHaveBeenCalled();
});

it('uses only the session owner for both workspace operations', async () => {
  vault.getSession.mockReturnValue({ id: 'ada' });
  vault.readUserWorkspace.mockReturnValue({ count: 2 });
  expect(await send('GET', '/api/workspace?user=lin')).toMatchObject({
    status: 200, body: { ok: true, kv: { count: 2 } }
  });
  expect(vault.readUserWorkspace).toHaveBeenCalledExactlyOnceWith('ada');
  expect((await send('PUT', '/api/workspace', '{"user":"lin","kv":{"count":3}}')).status).toBe(200);
  expect(vault.writeUserWorkspace).toHaveBeenCalledExactlyOnceWith('ada', { count: 3 });
});

it.each([
  ['signup', 'signUp', 201, 400],
  ['signin', 'signIn', 200, 401]
])('preserves the %s cookie and distinct error status', async (path, action, ok, failure) => {
  const user = { id: 'ada' };
  vault[action].mockResolvedValueOnce({ user, sessionToken: 'example' }).mockRejectedValueOnce(new Error('Declined'));
  const url = '/api/auth/' + path;
  const answer = await send('POST', url);
  expect(answer.status).toBe(ok);
  expect(answer.body).toEqual({ ok: true, user });
  expect(answer.headers['Set-Cookie']).toContain('pg_local_session=example; HttpOnly;');
  expect(await send('POST', url)).toMatchObject({ status: failure, body: { error: 'Declined' } });
});

it('keeps malformed bodies inside the server error boundary', async () => {
  expect(await send('POST', '/api/auth/signin', '{')).toMatchObject({
    status: 500, body: { error: 'Internal server error' }
  });
  expect(vault.signIn).not.toHaveBeenCalled();
});
