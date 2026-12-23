import { LogIn } from 'lucide-react';
import { useAuth } from './AuthContext';

/** Sign Up and Sign In for guests. Signed-in accounts are managed in Account Settings. */
export function AuthBadge({ className }: { className?: string }) {
  const { status, openAuthModal } = useAuth();
  if (status !== 'guest') return null;

  return (
    <div className={className}>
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
    </div>
  );
}
