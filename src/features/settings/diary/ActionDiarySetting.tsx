import { useState, useSyncExternalStore } from 'react';
import { exportDiary } from '../../../core/diary/book';
import { chooseDiary, diaryStateNow, forgetDiary, send, subscribeDiary } from '../../../core/diary/keeper';
import type { DiaryState } from '../../../core/diary/server';
import { triggerDownload } from '../../../core/export/runExport';
import { getActiveUserScopeId } from '../../../core/storage/scope';
import { useSay } from '../../../core/ui/useSay';
import { toIsoDate } from '../../../domain/reminders/schedule';
import { SettingQuestion, SettingRow, SettingSwitch, type Answer } from '../SettingRow';

const HINT =
  'Keeps a list of what you do here, such as adding, moving and finishing tasks, and saves it with your account. ' +
  'Later the app can use it to show what helps you. Your words, your searches and your location stay out of it.';
/** What to add when nothing more is written. */
const PAUSED = {
  on: '',
  off: ' It is off. What it already holds stays until you delete it.',
  closed: ' It is paused for everyone at the moment.',
  full: ' There is no room for more at the moment.'
};
const FAILED: Answer = { words: 'We could not reach the server. Please try again.', failed: true };

/** The action diary: on or off, a copy to keep, and deleting it. Not shown to accounts that have none. */
export function ActionDiarySetting() {
  const state = useSyncExternalStore(subscribeDiary, diaryStateNow);
  const uid = getActiveUserScopeId();
  if (!uid || state === 'none' || state === 'checking') return null;
  // With another account it starts anew, so an old answer is not taken for a new one.
  return <Diary key={uid} uid={uid} state={state} />;
}

function Diary({ uid, state }: { uid: string; state: Exclude<DiaryState, 'none' | 'checking'> }) {
  const say = useSay();
  const [isMaking, setIsMaking] = useState(false);
  const [fileAnswer, setFileAnswer] = useState<Answer | null>(null);
  const [deleteAnswer, setDeleteAnswer] = useState<Answer | null>(null);

  const download = async () => {
    setIsMaking(true);
    setFileAnswer(null);
    try {
      // The last minute may not be in the database yet.
      await send(uid);
      const name = `action-diary-${toIsoDate(new Date())}.json`;
      triggerDownload(new Blob([await exportDiary(uid)], { type: 'application/json' }), name);
      say(`Downloaded ${name}`);
    } catch {
      setFileAnswer(FAILED);
    } finally {
      setIsMaking(false);
    }
  };

  const forget = async () => {
    setDeleteAnswer(null);
    try {
      await forgetDiary(uid);
      say('Your diary is deleted');
    } catch {
      setDeleteAnswer(FAILED);
    }
  };

  const about = { name: 'Action Diary', hint: HINT + PAUSED[state] };
  return (
    <>
      {state === 'on' || state === 'off' ? (
        <SettingSwitch
          {...about}
          on={state === 'on'}
          onChange={(on) => void chooseDiary(uid, on).catch(() => say(FAILED.words))}
        />
      ) : (
        <SettingRow {...about} />
      )}
      <SettingRow name="Your diary as a file" hint="Everything the diary holds, as a JSON file." answer={fileAnswer}>
        <button type="button" className="btn" disabled={isMaking} onClick={() => void download()}>
          Download
        </button>
      </SettingRow>
      <SettingQuestion
        name="Delete the diary"
        hint="Deletes everything it holds, here and on our server. The diary itself stays on or off, as you chose."
        answer={deleteAnswer}
        press="Delete"
        question="This cannot be undone."
        yes="Delete the diary"
        no="Keep it"
        working="Deleting…"
        danger
        run={forget}
      />
    </>
  );
}
