import { AlertCircle, LogIn, LogOut, RefreshCw } from 'lucide-react';
import { AccountAvatar } from '../avatar/Avatar';
import { useAuth } from './AuthContext';

export function AuthBadge({ onOpenSettings }: { onOpenSettings?: () => void } = {}) {
  const { status, user, providerName, syncStatus, openAuthModal, signOut, syncNow } = useAuth();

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
      <div className="auth-capsule-pair">
        <button
          type="button"
          onClick={() => (onOpenSettings ? onOpenSettings() : void syncNow())}
          className="auth-user-chip cursor-pointer"
          title={`${user.email} (${providerLabel}) · ${syncLabel} — Click for Account Settings`}
        >
          <AccountAvatar uid={user.id} />
          {isError ? (
            <AlertCircle size={13} className="text-[#fca5a5] shrink-0" aria-hidden="true" />
          ) : isSyncing ? (
            <RefreshCw size={13} className="text-[#93c5fd] animate-spin shrink-0" aria-hidden="true" />
          ) : null}
          <span className="truncate max-w-[110px]">@{user.username}</span>
        </button>
        <button
          type="button"
          onClick={() => void signOut()}
          title={providerName === 'supabase' ? 'Sign out everywhere' : 'Sign out back to Guest mode'}
          className="auth-action-btn"
        >
          <LogOut size={12} aria-hidden="true" />
          <span>{providerName === 'supabase' ? 'Sign out all' : 'Sign Out'}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="auth-capsule-pair">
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
