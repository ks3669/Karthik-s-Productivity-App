import { LogIn, LogOut, ShieldCheck, User } from 'lucide-react';
import { useAuth } from './AuthContext';

export function AuthBadge() {
  const { status, user, guestId, providerName, openAuthModal, signOut } = useAuth();

  if (status === 'authenticated' && user) {
    return (
      <div className="auth-pill-group">
        <span
          className="auth-user-chip"
          title={`${user.email} (${providerName === 'supabase' ? 'Supabase Cloud' : 'Encrypted Local Vault'})`}
        >
          <ShieldCheck size={13} className="text-[#6ee7b7]" aria-hidden="true" />
          <span className="truncate max-w-[130px]">@{user.username}</span>
        </span>
        <button
          type="button"
          onClick={() => void signOut()}
          title="Sign out back to Guest mode"
          className="auth-action-btn"
        >
          <LogOut size={12} aria-hidden="true" />
          <span>Sign Out</span>
        </button>
      </div>
    );
  }

  return (
    <div className="auth-pill-group">
      <span
        className="auth-guest-chip"
        title={`Guest session cookie (${guestId.slice(0, 12)})`}
      >
        <User size={12} aria-hidden="true" />
        <span>Guest</span>
      </span>
      <button
        type="button"
        onClick={() => openAuthModal('signin')}
        className="auth-action-btn auth-signin-btn"
      >
        <LogIn size={12} aria-hidden="true" />
        <span>Sign In</span>
      </button>
    </div>
  );
}
