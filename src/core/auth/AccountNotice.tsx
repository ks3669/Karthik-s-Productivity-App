import { useAuth } from './AuthContext';

/** One message about the account itself, such as that it was deleted. It stays until dismissed. */
export function AccountNotice() {
  const { accountNotice, dismissAccountNotice } = useAuth();
  if (!accountNotice) return null;
  return (
    <div role="alert" className="notice ws-notice">
      <span>{accountNotice}</span>
      <button type="button" className="link-btn" onClick={dismissAccountNotice}>Dismiss</button>
    </div>
  );
}
