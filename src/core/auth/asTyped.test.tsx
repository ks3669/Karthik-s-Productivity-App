// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { PasswordField } from './PasswordField';

const files = import.meta.glob<string>('/src/**/*.tsx', { query: '?raw', import: 'default', eager: true });
const SECRET = /password|passphrase|recoveryKey/i;

it('takes every password, passphrase and recovery key exactly as typed, and checks no spelling there', () => {
  const secrets = Object.entries(files)
    .filter(([path]) => !path.includes('.test.'))
    .flatMap(([path, code]) =>
      // A field with all its attributes. `=>` is not its end.
      [...code.matchAll(/<(?:input|textarea)\b(?:=>|[^>])*>/g)].map(([field]) => ({ path, field }))
    )
    .filter(({ field }) => SECRET.test(field));
  expect(secrets.filter(({ field }) => !field.includes('{...AS_TYPED}'))).toEqual([]);
  // Signing in and up, deleting, the vault in Settings, and three in the window that unlocks it.
  expect(secrets.map(({ path }) => path.split('/').pop()).sort()).toEqual([
    'DeleteAccount.tsx',
    'E2eeSettingsSection.tsx',
    'PasswordField.tsx',
    'VaultUnlockModal.tsx',
    'VaultUnlockModal.tsx',
    'VaultUnlockModal.tsx'
  ]);
});

it('keeps it that way while the password is shown', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => root.render(<PasswordField label="Password" value="Made up 1!" onChange={() => {}} />));
  const field = host.querySelector('input')!;
  for (const type of ['password', 'text']) {
    expect(field.type).toBe(type);
    expect(['spellcheck', 'autocapitalize', 'autocorrect'].map((name) => field.getAttribute(name))).toEqual(['false', 'none', 'off']);
    await act(async () => host.querySelector('button')!.click());
  }
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
