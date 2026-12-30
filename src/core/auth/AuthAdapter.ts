import type { GuestWork } from './guestWork';

export interface AuthUser {
  id: string;
  username: string;
  /** What to call them, as they said it with the new account. See `nameFor`. */
  called?: string;
  email: string;
  createdAt: number;
  provider: 'local-encrypted' | 'supabase';
  needsUsername?: boolean;
}

export interface SignUpInput {
  username: string;
  /** What to call them, if they said so. */
  called?: string;
  email: string;
  password: string;
  migrateGuestData?: GuestWork;
}

export interface SignInInput {
  identifier: string; // Email or Username
  password: string;
  migrateGuestData?: GuestWork;
}

export type SignOutScope = 'local' | 'global';

/**
 * A "no" from the sign-in service that the window can do something about:
 * `confirm`: the address has to be confirmed first, with the link in the mail.
 * `taken`: somebody has this username.
 * `wrong`: the address and the password do not belong together.
 * `service`: nobody's mistake. The service has a problem, or it asks to wait.
 * `silent`: no clear answer came back, so nobody knows what became of it.
 */
export class AuthTrouble extends Error {
  constructor(readonly kind: 'confirm' | 'taken' | 'wrong' | 'service' | 'silent', words: string) {
    super(words);
  }
}

export interface AuthAdapter {
  readonly providerName: 'local-encrypted' | 'supabase';
  getSession: () => Promise<AuthUser | null>;
  signUp: (input: SignUpInput) => Promise<AuthUser>;
  signIn: (input: SignInInput) => Promise<AuthUser>;
  signOut: (scope?: SignOutScope) => Promise<void | boolean>;
}
