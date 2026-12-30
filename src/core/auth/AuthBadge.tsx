import { useAuth } from './AuthContext';

/** The way in for guests on a phone. The window behind it also makes a new account. */
export function AuthBadge({ className }: { className?: string }) {
  const { status, openAuthModal } = useAuth();
  if (status !== 'guest') return null;

  return (
    <div className={className}>
      <button type="button" onClick={() => openAuthModal('signin')} className="btn btn-ghost auth-signin-btn">
        Sign in
      </button>
    </div>
  );
}
