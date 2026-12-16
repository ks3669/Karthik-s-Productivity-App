import { AlertCircle, LogIn, LogOut, RefreshCw, Settings, ShieldCheck, User } from 'lucide-react';
import { useAuth } from './AuthContext';

export function AuthBadge({ onOpenSettings }: { onOpenSettings?: () => void } = {}) {
  const { status, user, guestId, providerName, syncStatus, openAuthModal, signOut, syncNow } =
    useAuth();

  if (status === 'authenticated' && user) {
    const isError = syncStatus.state === 'error';
    const isSyncing = syncStatus.state === 'syncing';
    const providerLabel = providerName === 'supabase' ? 'Supabase Cloud' : 'Encrypted Local Vault';
    const syncLabel = isError
      ? syncStatus.lastError || 'Sync issue'
      : isSyncing
        ? 'Syncing across devices...'
        : 'Synced';

    return (
      <div className="auth-pill-group">
        <button
          type="button"
          onClick={() => (onOpenSettings ? onOpenSettings() : void syncNow())}
          className="auth-user-chip cursor-pointer"
          title={`${user.email} (${providerLabel}) · ${syncLabel} — Click for Account Settings`}
        >
          {isError ? (
            <AlertCircle size={13} className="text-[#fca5a5]" aria-hidden="true" />
          ) : isSyncing ? (
            <RefreshCw size={13} className="text-[#93c5fd] animate-spin" aria-hidden="true" />
          ) : (
            <ShieldCheck size={13} className="text-[#6ee7b7]" aria-hidden="true" />
          )}
          <span className="truncate max-w-[130px]">@{user.username}</span>
        </button>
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
      {onOpenSettings ? (
        <button
          type="button"
          onClick={onOpenSettings}
          className="auth-guest-chip cursor-pointer"
          title={`Guest session (${guestId.slice(0, 12)}) — Click for Theme & App Settings`}
        >
          <Settings size={12} aria-hidden="true" />
          <span>Guest</span>
        </button>
      ) : (
        <span
          className="auth-guest-chip"
          title={`Guest session cookie (${guestId.slice(0, 12)})`}
        >
          <User size={12} aria-hidden="true" />
          <span>Guest</span>
        </span>
      )}
      <button
        type="button"
        onClick={() => openAuthModal('signup')}
        className="auth-action-btn auth-signup-btn"
      >
        <span>Sign Up</span>
      </button>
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
