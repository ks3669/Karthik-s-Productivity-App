// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
// @ts-expect-error ESM serverless endpoint without .d.ts
import authHandler from '../../../api/auth.js';
import { resendConfirmation, supabaseAuthAdapter } from './supabaseAuthAdapter';

// From the answer of the sign-in service, through our server, to what the window is told. The other tests look
// at one side each. Here the two have to understand each other.

const EMAIL = 'maya@example.invalid';
const NOT_REACHED = 'The sign-in service cannot be reached right now. Please try again in a few minutes.';
const TOO_OFTEN = 'Many tries in a short time. Please wait a few minutes.';
const NO_MAIL = 'No mail can be sent right now, so your account is not ready. Please try again in an hour.';
const MAY_EXIST = 'No clear answer came back, but your account may exist. Look into your mail before you try again.';

const service = vi.fn<() => Promise<Response>>();
let caller = 0;

/** Our own server, as the page reaches it. */
async function ourServer(request: RequestInit): Promise<Response> {
  let status = 200;
  let body: unknown;
  await authHandler(
    {
      method: request.method,
      headers: { host: 'app.example.com', origin: 'https://app.example.com', 'x-forwarded-for': `10.1.0.${caller}` },
      body: request.body
    },
    {
      status(code: number) {
        status = code;
        return this;
      },
      setHeader() {},
      json(payload: unknown) {
        body = payload;
      }
    }
  );
  return Response.json(body, { status });
}

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon_key_123');
  vi.stubGlobal('fetch', (url: string, request: RequestInit) => (url === '/api/auth' ? ourServer(request) : service()));
  service.mockReset();
  caller += 1;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const PRESSES = {
  'Create account': () => supabaseAuthAdapter.signUp({ username: 'maya', email: EMAIL, password: 'Made up 1!' }),
  'Sign in': () => supabaseAuthAdapter.signIn({ identifier: EMAIL, password: 'Made up 1!' }),
  'Send it again': () => resendConfirmation(EMAIL)
};
const FAULT = { code: 500, error_code: 'unexpected_failure' };

it.each<[keyof typeof PRESSES, string, number, unknown, string, string?]>([
  ['Create account', 'a mail is on its way, or the address has an account', 200, { id: 'u1', email: EMAIL }, 'confirm'],
  ['Create account', 'pressed twice within a minute', 429,
    { error_code: 'over_email_send_rate_limit', msg: 'For security purposes, you can only request this after 43 seconds.' }, 'confirm'],
  ['Create account', 'the username is taken', 500, { ...FAULT, msg: 'Database error saving new user' }, 'taken',
    'This username is taken. Please choose another one.'],
  ['Create account', 'the mail service refuses', 500, { ...FAULT, msg: 'Error sending confirmation email' }, 'service', NO_MAIL],
  ['Create account', 'no more mails in this hour', 429, { error_code: 'over_email_send_rate_limit', msg: 'email rate limit exceeded' }, 'service', NO_MAIL],
  ['Create account', 'somebody on the way gave up', 504, null, 'silent', MAY_EXIST],
  ['Create account', 'too many tries', 429, { error_code: 'over_request_rate_limit', msg: 'Request rate limit reached' }, 'service', TOO_OFTEN],
  ['Create account', 'the plan is used up', 402, { message: 'Restricted' }, 'service', NOT_REACHED],
  ['Create account', 'the project is asleep', 540, null, 'service', NOT_REACHED],
  ['Sign in', 'the address is not confirmed', 400, { error_code: 'email_not_confirmed', msg: 'Email not confirmed' }, 'confirm'],
  ['Sign in', 'the password is wrong', 400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 'wrong', 'Invalid email or password.'],
  ['Sign in', 'too many tries', 429, { error_code: 'over_request_rate_limit', msg: 'Request rate limit reached' }, 'service', TOO_OFTEN],
  ['Sign in', 'the project is asleep', 540, null, 'service', NOT_REACHED],
  ['Sign in', 'the plan is used up', 402, { message: 'Restricted' }, 'service', NOT_REACHED]
])('"%s" when %s', async (press, _, status, body, kind, words) => {
  service.mockResolvedValue(Response.json(body, { status }));
  const err = await PRESSES[press]().catch((reason: unknown) => reason);
  expect(err).toMatchObject({ kind, ...(words && { message: words }) });
});

it.each([
  ['Create account', 'silent', MAY_EXIST],
  ['Sign in', 'service', NOT_REACHED],
  ['Send it again', 'service', NOT_REACHED]
] as const)('"%s" when our server cannot reach the service', async (press, kind, words) => {
  service.mockRejectedValue(new TypeError('fetch failed'));
  expect(await PRESSES[press]().catch((reason: unknown) => reason)).toMatchObject({ kind, message: words });
});

it.each([200, 400, 429, 500, 504])('"Send it again" sounds the same whatever the service says: %s', async (status) => {
  service.mockResolvedValue(Response.json({ msg: 'In the words of the service.' }, { status }));
  await expect(PRESSES['Send it again']()).resolves.toBeUndefined();
});
