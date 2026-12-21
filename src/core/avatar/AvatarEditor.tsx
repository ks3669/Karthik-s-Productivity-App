import { useRef, useState } from 'react';
import { Camera, Upload, X } from 'lucide-react';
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
          dialog.current?.showModal();
        }}>
        <Avatar value={saved} size={52} />
        <Camera size={20} aria-hidden="true" />
      </button>
      <dialog ref={dialog} className="picture-dialog settings-card" aria-label="Profile picture"
        onCancel={event => { if (busy) event.preventDefault(); }}>
        <header>
          <h2>Profile picture</h2>
          <button disabled={busy} aria-label="Close" onClick={() => dialog.current?.close()}><X size={18} /></button>
        </header>
        <section>
          <Avatar value={draft} size={76} />
          <div>
            <input hidden type="file" ref={input} accept="image/jpeg,image/png,image/webp"
              onChange={event => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void upload(file);
              }} />
            <button disabled={busy} onClick={() => input.current?.click()}><Upload size={15} /> Upload photo</button>
            <small>JPG, PNG or WebP · Up to 10 MB</small>
          </div>
        </section>
        {error && <p role="alert">{error}</p>}
        <strong>Landscapes · {options.length}</strong>
        <div className="picture-grid">
          {options.map(({ name, id }) => (
            <button key={id} title={name} aria-label={name} aria-pressed={draft === id}
              disabled={busy} onClick={() => { setDraft(id); setError(''); }}>
              <Avatar value={id} size={36} />
            </button>
          ))}
        </div>
        <footer>
          <button disabled={busy} onClick={() => { setDraft(defaultAvatar(uid)); setError(''); }}>Use default</button>
          <button disabled={busy || draft === saved} onClick={save}>Save changes</button>
        </footer>
      </dialog>
    </>
  );
}
