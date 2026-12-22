export interface AuthUser {
  id: string;
  username: string;
  email: string;
  createdAt: number;
  provider: 'local-encrypted' | 'supabase';
  needsUsername?: boolean;
}

export interface SignUpInput {
  username: string;
  email: string;
  password: string;
  migrateGuestData?: boolean;
}

export interface SignInInput {
  identifier: string; // Email or Username
  password: string;
  migrateGuestData?: boolean;
}

export type SignOutScope = 'local' | 'global';

export interface AuthAdapter {
  readonly providerName: 'local-encrypted' | 'supabase';
  getSession: () => Promise<AuthUser | null>;
  signUp: (input: SignUpInput) => Promise<AuthUser>;
  signIn: (input: SignInInput) => Promise<AuthUser>;
  signOut: (scope?: SignOutScope) => Promise<void | boolean>;
}
