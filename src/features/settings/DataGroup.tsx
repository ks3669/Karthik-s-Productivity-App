import { useState } from 'react';
import { useAuth } from '../../core/auth/AuthContext';
import { EXPORT_FORMATS } from '../../core/export/ExportChoices';
import { notInPdf } from '../../core/export/pdfLetters';
import { runExport } from '../../core/export/runExport';
import type { ExportFormat } from '../../core/export/types';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { getSyncStatus, localStore, syncUserWorkspaceNow } from '../../core/storage/localStore';
import { useSay } from '../../core/ui/useSay';
import { SettingGroup, SettingQuestion, SettingRow, type Answer } from './SettingRow';

const BACKUP_FORMATS: typeof EXPORT_FORMATS = [...EXPORT_FORMATS, { id: 'json', label: 'JSON' }];

/** Your work as a file, and loading it again. */
export function DataGroup() {
  const { status, user } = useAuth();
  const say = useSay();
  const [isSaving, setIsSaving] = useState(false);
  const [backupAnswer, setBackupAnswer] = useState<Answer | null>(null);
  const uid = status === 'authenticated' ? user?.id : undefined;

  const handleFullBackup = async (format: ExportFormat) => {
    setIsSaving(true);
    setBackupAnswer(null);
    try {
      const { name, missing } = await runExport('all', format);
      say(missing.length ? 'Downloaded, but a PDF cannot show everything here' : `Downloaded ${name}`);
      // Whoever clears the data after the backup has to know this, so it stays to be read.
      if (missing.length) setBackupAnswer({ words: notInPdf(missing) });
    } catch {
      setBackupAnswer({ words: 'The file could not be made. Please try again.', failed: true });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SettingGroup name="Your data">
      <SettingRow
        name="Backup"
        hint="Download all your notes and reminders in one file. Statements are exported on the Finance page."
        answer={backupAnswer}
        wide
      >
        {BACKUP_FORMATS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className="chip chip-fill"
            aria-label={`Download everything as ${label}`}
            disabled={isSaving}
            onClick={() => void handleFullBackup(id)}
          >
            {label}
          </button>
        ))}
      </SettingRow>
      {/* With another account it starts anew, so an old answer is not taken for a new one. */}
      {uid && <ReloadFromCloud key={uid} uid={uid} />}
    </SettingGroup>
  );
}

function ReloadFromCloud({ uid }: { uid: string }) {
  const say = useSay();
  const [answer, setAnswer] = useState<Answer | null>(null);

  const handleReload = async () => {
    setAnswer(null);
    await localStore.remove(STORAGE_KEYS.BRIEFING_CACHE);
    await syncUserWorkspaceNow(uid, { forceDispatch: true, fullRefresh: true });
    const { state, lastError } = getSyncStatus();
    if (state === 'error') setAnswer({ words: lastError || 'Sync unavailable', failed: true });
    else say('Everything is loaded again');
  };

  return (
    <SettingQuestion
      name="Reload from the cloud"
      hint="Loads your notes and reminders again from the cloud, in case something here looks old."
      answer={answer}
      press="Reload"
      question="Load everything again?"
      yes="Yes, reload"
      no="Not now"
      working="Loading…"
      run={handleReload}
    />
  );
}

/**
 * Deletes the statements of a guest. A Finance page that is open in this tab or in another one still shows them. So it
 * hears that something has changed, and reads what is left.
 */
async function clearGuestFinance() {
  await localStore.remove(STORAGE_KEYS.FINANCE);
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel('finance-saved');
  channel.postMessage({ from: null });
  channel.close();
}

/** For guests only. It stands apart from the rest, like deleting the account. */
export function ClearGuestWorkspace() {
  const say = useSay();
  const handleClear = async () => {
    await localStore.remove(STORAGE_KEYS.BRIEFING_CACHE);
    await localStore.remove(STORAGE_KEYS.REMINDERS);
    await localStore.remove(STORAGE_KEYS.NOTES);
    await clearGuestFinance();
    // The timer comes last. When it goes, another tab reads both again.
    await localStore.remove(STORAGE_KEYS.POMODORO_HISTORY);
    await localStore.remove(STORAGE_KEYS.POMODORO_STATE);
    window.dispatchEvent(new CustomEvent('playground:storage-scope-changed'));
    say('Your reminders, notes and statements here are deleted');
  };
  return (
    <SettingQuestion
      apart
      name="Clear guest workspace"
      hint="Deletes the guest reminders, notes and statements on this device and sets the timer and today's minutes back. The Recycle Bin stays as it is."
      press="Clear data"
      question="This cannot be undone."
      yes="Delete all of it"
      no="Keep them"
      working="Deleting…"
      danger
      run={handleClear}
    />
  );
}
