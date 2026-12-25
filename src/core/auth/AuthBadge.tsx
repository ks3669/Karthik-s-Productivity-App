import { useAuth } from './AuthContext';

/** Sign up and sign in for guests on a phone. Signed-in accounts are managed in Settings. */
export function AuthBadge({ className }: { className?: string }) {
  const { status, openAuthModal } = useAuth();
  if (status !== 'guest') return null;

  return (
    <div className={className}>
      <button type="button" onClick={() => openAuthModal('signup')} className="btn btn-ghost">
        Sign up
      </button>
      <button type="button" onClick={() => openAuthModal('signin')} className="btn auth-signin-btn">
        Sign in
      </button>
    </div>
  );
}
