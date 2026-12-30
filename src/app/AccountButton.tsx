import { CircleUserRound } from 'lucide-react';
import { AccountAvatar } from '../core/avatar/Avatar';
import { prefetchService } from './prefetch';

interface AccountButtonProps {
  /** Signed-in account whose picture is shown. Guests get a neutral icon. */
  accountId?: string;
  label: string;
  /** Adds a warning dot, so a failed sync is noticed without opening settings. */
  syncIssue?: boolean;
  onOpen: () => void;
}

/** On phones, in the top corner of Home: the account, with the themes and all settings behind it. */
export function AccountButton({ accountId, label, syncIssue = false, onOpen }: AccountButtonProps) {
  const name = syncIssue ? `${label}, sync issue` : label;
  return (
    <button
      type="button"
      className="icon-btn ws-account"
      aria-label={name}
      title={name}
      onPointerDown={() => void prefetchService('settings')}
      onClick={onOpen}
    >
      {accountId
        ? <AccountAvatar uid={accountId} size={28} />
        : <CircleUserRound size={24} strokeWidth={1.6} aria-hidden="true" />}
      {syncIssue && <i className="ws-alert-dot" aria-hidden="true" />}
    </button>
  );
}
