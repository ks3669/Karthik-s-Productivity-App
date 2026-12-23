import { useAuth } from './AuthContext';

/** One message about the account itself, such as that it was deleted. It stays until dismissed. */
export function AccountNotice() {
  const { accountNotice, dismissAccountNotice } = useAuth();
  if (!accountNotice) return null;
  return (
    <div role="alert" className="mb-4 mt-3 flex flex-wrap items-center justify-center gap-3 px-4 text-center text-sm font-medium">
      <span>{accountNotice}</span>
      <button type="button" className="underline" onClick={dismissAccountNotice}>Dismiss</button>
    </div>
  );
}
