import type { AuthAdapter, AuthUser, SignInInput, SignUpInput } from './AuthAdapter';
import { localCryptoAuthAdapter } from './localCryptoAuthAdapter';

function isNetworkOrUnavailable(res: Response): boolean {
  return res.status === 404 || res.status === 502 || res.status === 503;
}

/**
 * Shared localhost server AuthAdapter backed by `local-notifier/server.mjs`.
 * Shares salted PBKDF2-SHA256 + AES-256-GCM accounts and per-user data across
 * Chrome, Safari, and Antigravity's built-in browser on http://localhost:8765.
 * Transparently falls back to browser IndexedDB crypto auth if no local server is running.
 */
export const localServerAuthAdapter: AuthAdapter = {
  providerName: 'local-encrypted',

  async getSession(): Promise<AuthUser | null> {
    try {
      const res = await fetch('/api/auth/session', { credentials: 'same-origin' });
      if (isNetworkOrUnavailable(res)) {
        return localCryptoAuthAdapter.getSession();
      }
      if (!res.ok) return null;
      const data = (await res.json()) as { ok?: boolean; user?: AuthUser | null };
      return data.user ?? null;
    } catch {
      return localCryptoAuthAdapter.getSession();
    }
  },

  async signUp(input: SignUpInput): Promise<AuthUser> {
    try {
      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input)
      });
      if (isNetworkOrUnavailable(res)) {
        return localCryptoAuthAdapter.signUp(input);
      }
      const data = (await res.json()) as { ok?: boolean; user?: AuthUser; error?: string };
      if (!res.ok || !data.user) {
        throw new Error(data.error || 'Unable to create account.');
      }
      return data.user;
    } catch (err) {
      if (err instanceof TypeError) {
        return localCryptoAuthAdapter.signUp(input);
      }
      throw err;
    }
  },

  async signIn(input: SignInInput): Promise<AuthUser> {
    try {
      const res = await fetch('/api/auth/signin', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input)
      });
      if (isNetworkOrUnavailable(res)) {
        return localCryptoAuthAdapter.signIn(input);
      }
      const data = (await res.json()) as { ok?: boolean; user?: AuthUser; error?: string };
      if (!res.ok || !data.user) {
        throw new Error(data.error || 'Invalid email/username or password.');
      }
      return data.user;
    } catch (err) {
      if (err instanceof TypeError) {
        return localCryptoAuthAdapter.signIn(input);
      }
      throw err;
    }
  },

  async signOut(): Promise<void> {
    try {
      const res = await fetch('/api/auth/signout', {
        method: 'POST',
        credentials: 'same-origin'
      });
      if (isNetworkOrUnavailable(res)) {
        await localCryptoAuthAdapter.signOut();
      }
    } catch {
      await localCryptoAuthAdapter.signOut();
    }
  }
};
