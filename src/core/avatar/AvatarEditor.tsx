import { useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';
import { openModal } from '../ui/useFocusTrap';
import { Avatar, saveAvatar, useAvatar } from './Avatar';
import { defaultAvatar, options, resizePhoto, type AvatarValue } from './avatarModel';
import './avatar.css';

export function AvatarEditor({ uid }: { uid: string }) {
  const saved = useAvatar(uid);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<AvatarValue>(saved);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function upload(file: File) {
    setBusy(true);
    setError('');
    try {
      setDraft(await resizePhoto(file));
    } catch {
      setError('Choose a readable JPG, PNG or WebP up to 10 MB.');
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    try {
      await saveAvatar(uid, draft);
      dialog.current?.close();
    } catch {
      setError('Could not save your picture. Check your session and device storage.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="profile-picture" title="Change profile picture"
        aria-label="Change profile picture" onClick={() => {
          setDraft(saved);
          setError('');
          if (dialog.current) openModal(dialog.current);
        }}>
        <Avatar value={saved} size={48} />
        <Camera size={20} aria-hidden="true" />
      </button>
      <dialog ref={dialog} className="dialog picture-dialog" aria-labelledby="pictureTitle"
        onCancel={event => { if (busy) event.preventDefault(); }}>
        <h2 id="pictureTitle" className="dialog-title">Profile picture</h2>
        <section>
          <Avatar value={draft} size={72} />
          <div>
            <input hidden type="file" ref={input} accept="image/jpeg,image/png,image/webp"
              onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void upload(file);
              }} />
            <button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>Upload photo</button>
            {/* What went wrong takes the place of the rule, so the pictures below do not move. */}
            {error ? <p key="wrong" role="alert" className="hint is-wrong">{error}</p>
              : <p key="rule" className="hint">JPG, PNG or WebP, up to 10 MB</p>}
          </div>
        </section>
        <h3 className="section-label">Or pick one of {options.length} landscapes</h3>
        <div className="picture-grid">
          {options.map(({ name, id }) => (
            <button key={id} type="button" title={name} aria-label={name} aria-pressed={draft === id}
              disabled={busy} onClick={() => { setDraft(id); setError(''); }}>
              <Avatar value={id} size={36} />
            </button>
          ))}
        </div>
        <footer className="dialog-actions">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => { setDraft(defaultAvatar(uid)); setError(''); }}>Use default</button>
          <button type="button" className="btn btn-primary" disabled={busy || draft === saved} onClick={save}>Save changes</button>
        </footer>
        <button type="button" className="icon-btn dialog-close" disabled={busy} aria-label="Close" data-tooltip="Close" onClick={() => dialog.current?.close()}><X size={17} aria-hidden="true" /></button>
      </dialog>
    </>
  );
}
