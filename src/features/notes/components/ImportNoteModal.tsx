import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, Check, FileUp, Sparkles, Upload, X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { getValidSupabaseAccessToken } from '../../../core/auth/supabaseAuthAdapter';
import { createScheduledRemindersBatch } from '../../../core/bridge/playgroundBridge';
import { isCloudSyncConfigured } from '../../../core/storage/cloudSyncAdapter';
import { useFocusTrap } from '../../../core/ui/useFocusTrap';
import { formatScheduleSummary, toIsoDate } from '../../reminders/utils/schedule';
import {
  extractTextFromImportedFile,
  inferTitleFromContent,
  localPrettifyAndExtract,
  markdownToTipTapHtml,
  prepareTextForPrettify,
  type ExtractedReminderCandidate,
  type ImportedNoteResult
} from '../utils/noteImporter';

interface ImportNoteModalProps {
  open: boolean;
  onClose: () => void;
  onImported: (result: { noteTitle: string; noteHtml: string; remindersAdded: number }) => void;
}

const PRETTIFY_CLIENT_CACHE_PREFIX = 'karthik_pg_prettify_v1_';

async function hashContent(text: string): Promise<string> {
  try {
    if (crypto?.subtle) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 24);
    }
  } catch {
    // Fallback hash below.
  }
  let h = 0;
  for (let i = 0; i < text.length; i++) {
    h = (Math.imul(31, h) + text.charCodeAt(i)) | 0;
  }
  return String(h);
}

export function ImportNoteModal({ open, onClose, onImported }: ImportNoteModalProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backdropPressedRef = useRef(false);
  useFocusTrap(cardRef, open);

  const [titleInput, setTitleInput] = useState('');
  const [rawText, setRawText] = useState('');
  const [fileLabel, setFileLabel] = useState<string | null>(null);
  const [busyMode, setBusyMode] = useState<'file' | 'prettify' | 'saving' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportedNoteResult | null>(null);
  const [candidates, setCandidates] = useState<ExtractedReminderCandidate[]>([]);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const resetAll = () => {
    setTitleInput('');
    setRawText('');
    setFileLabel(null);
    setBusyMode(null);
    setErrorMsg(null);
    setPreview(null);
    setCandidates([]);
  };

  const handleClose = () => {
    resetAll();
    onClose();
  };

  const handleFilePicked = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    setPreview(null);
    setBusyMode('file');
    try {
      const parsed = await extractTextFromImportedFile(file);
      setTitleInput((prev) => prev.trim() || parsed.title);
      setRawText(parsed.text);
      setFileLabel(`${file.name} (${parsed.format.toUpperCase()})`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to read that file.');
    } finally {
      setBusyMode(null);
    }
  };

  const handleNormalImport = async () => {
    const clean = rawText.trim();
    if (!clean) {
      setErrorMsg('Drop a file or paste some text first.');
      return;
    }
    setBusyMode('saving');
    try {
      const finalTitle = titleInput.trim() || inferTitleFromContent(clean);
      const finalHtml = markdownToTipTapHtml(clean);
      onImported({ noteTitle: finalTitle, noteHtml: finalHtml, remindersAdded: 0 });
      handleClose();
    } finally {
      setBusyMode(null);
    }
  };

  const handlePrettifyImport = async () => {
    const clean = rawText.trim();
    if (!clean) {
      setErrorMsg('Drop a file or paste some text first.');
      return;
    }
    setErrorMsg(null);
    setBusyMode('prettify');
    try {
      const todayIso = toIsoDate(new Date());
      const { compactText, truncated } = prepareTextForPrettify(clean);
      const cacheKey = `${PRETTIFY_CLIENT_CACHE_PREFIX}${await hashContent(`${todayIso}|${titleInput}|${compactText}`)}`;

      try {
        const cachedRaw = window.sessionStorage.getItem(cacheKey);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw) as ImportedNoteResult;
          setPreview({ ...cached, cached: true });
          setCandidates(cached.reminders.map((r) => ({ ...r, selected: true })));
          return;
        }
      } catch {
        // Ignore session cache errors.
      }

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      let canCallCloudAi = true;
      if (isCloudSyncConfigured()) {
        const token = await getValidSupabaseAccessToken();
        if (!token) {
          canCallCloudAi = false;
        } else {
          headers.Authorization = `Bearer ${token}`;
        }
      }

      let finalResult: ImportedNoteResult | null = null;
      if (canCallCloudAi) {
        try {
          const res = await fetch('/api/prettify', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              todayIso,
              title: titleInput.trim(),
              text: compactText
            })
          });
          if (res.ok) {
            const data = (await res.json()) as {
              ok?: boolean;
              available?: boolean;
              cached?: boolean;
              result?: {
                title?: string;
                markdown: string;
                source?: ImportedNoteResult['source'];
                reminders?: Array<{
                  id: string;
                  title: string;
                  date: string | null;
                  time: string | null;
                  tag: 'General' | 'Today' | 'Urgent';
                }>;
              };
            };
            if (data.ok && data.available && data.result?.markdown) {
              const mappedReminders: ExtractedReminderCandidate[] = (
                data.result.reminders ?? []
              ).map((r, idx) => ({
                id: r.id || `rem_ai_${idx + 1}`,
                title: r.title,
                date: r.date ?? null,
                time: r.time ?? null,
                tag: r.tag || 'General',
                selected: true
              }));
              finalResult = {
                title: titleInput.trim() || data.result.title || inferTitleFromContent(compactText),
                html: markdownToTipTapHtml(data.result.markdown),
                reminders: mappedReminders,
                source: data.result.source || 'gemini',
                cached: Boolean(data.cached),
                truncated
              };
            }
          }
        } catch {
          // Fall through cleanly to local $0 structurer.
        }
      }

      if (!finalResult) {
        finalResult = localPrettifyAndExtract(titleInput, clean);
      }

      try {
        window.sessionStorage.setItem(cacheKey, JSON.stringify(finalResult));
      } catch {
        // Ignore quota errors.
      }

      setPreview(finalResult);
      setCandidates(finalResult.reminders);
    } finally {
      setBusyMode(null);
    }
  };

  const handleConfirmPrettifiedSave = async () => {
    if (!preview) return;
    setBusyMode('saving');
    try {
      const approved = candidates.filter((c) => c.selected);
      let addedCount = 0;
      if (approved.length > 0) {
        addedCount = await createScheduledRemindersBatch(
          approved.map((r) => ({
            title: r.title,
            date: r.date,
            time: r.time,
            tag: r.tag
          }))
        );
      }
      onImported({
        noteTitle: titleInput.trim() || preview.title,
        noteHtml: preview.html,
        remindersAdded: addedCount
      });
      handleClose();
    } finally {
      setBusyMode(null);
    }
  };

  const toggleCandidate = (id: string) => {
    setCandidates((prev) =>
      prev.map((c) => (c.id === id ? { ...c, selected: !c.selected } : c))
    );
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <m.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="rem-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="importNoteHeading"
          onPointerDown={(e) => {
            backdropPressedRef.current = e.target === e.currentTarget;
          }}
          onClick={(e) => {
            const started = backdropPressedRef.current;
            backdropPressedRef.current = false;
            if (started && e.target === e.currentTarget) handleClose();
          }}
        >
          <m.div
            ref={cardRef}
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="rem-modal-card auth-modal-card max-w-[580px]"
          >
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <h2 id="importNoteHeading" className="rem-modal-title inline-flex items-center gap-2">
                  <FileUp size={18} className="text-[#0b5270]" aria-hidden="true" />
                  <span>Smart Import</span>
                </h2>
                <p className="text-[0.8rem] opacity-75 m-0">
                  Drop .pdf, .docx, .md, .txt or paste messy notes. Choose Normal ($0) or Prettify.
                </p>
              </div>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close import dialog"
                className="sched-close-btn"
              >
                <X size={15} />
              </button>
            </div>

            {!preview ? (
              <div className="flex flex-col gap-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx,.md,.markdown,.txt,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="hidden"
                  onChange={(e) => {
                    void handleFilePicked(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />

                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    void handleFilePicked(e.dataTransfer.files?.[0]);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  className="import-dropzone"
                >
                  <Upload size={20} className="mx-auto mb-1.5 opacity-80" aria-hidden="true" />
                  <p className="text-[0.86rem] font-semibold m-0">
                    {busyMode === 'file'
                      ? 'Reading document in browser...'
                      : fileLabel
                        ? `Loaded: ${fileLabel}`
                        : 'Click or drop .pdf, .docx, .md, or .txt'}
                  </p>
                  <p className="text-[0.74rem] opacity-70 mt-1 mb-0">
                    Parsed locally on your device before anything touches AI.
                  </p>
                </div>

                <input
                  type="text"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  placeholder="Optional Note Title"
                  aria-label="Note title"
                  className="auth-input"
                />

                <textarea
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder="...or paste raw lecture notes, syllabus deadlines, or meeting bullets here"
                  rows={6}
                  aria-label="Raw note text"
                  className="auth-input min-h-[130px] resize-y"
                />

                {errorMsg && (
                  <p className="m-0 text-[0.8rem] font-semibold text-red-600">{errorMsg}</p>
                )}

                <div className="flex items-center justify-end gap-2.5 flex-wrap pt-1">
                  <button
                    type="button"
                    disabled={busyMode !== null || !rawText.trim()}
                    onClick={() => void handleNormalImport()}
                    className="rem-cancel-btn disabled:opacity-50"
                  >
                    {busyMode === 'saving' ? 'Importing...' : 'Normal Import ($0 · Instant)'}
                  </button>
                  <button
                    type="button"
                    disabled={busyMode !== null || !rawText.trim()}
                    onClick={() => void handlePrettifyImport()}
                    className="auth-submit-btn m-0 disabled:opacity-50"
                  >
                    <Sparkles size={14} aria-hidden="true" />
                    <span>
                      {busyMode === 'prettify' ? 'Structuring...' : 'Prettify + Find Reminders'}
                    </span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[0.88rem] font-bold truncate">
                    {titleInput.trim() || preview.title}
                  </span>
                  <span className="briefing-source-pill">
                    {preview.source === 'gemini'
                      ? 'AI · Gemini'
                      : preview.source === 'local'
                        ? 'Local Structurer ($0)'
                        : `AI · ${preview.source}`}
                    {preview.cached ? ' · Cached' : ''}
                  </span>
                </div>

                {preview.truncated && (
                  <p className="m-0 text-[0.74rem] opacity-75">
                    Trimmed to the first 6,000 characters to save AI credits.
                  </p>
                )}

                <div className="rem-preview-box max-h-[160px] overflow-y-auto text-[0.82rem] leading-relaxed">
                  <div
                    className="note-reader-content"
                    dangerouslySetInnerHTML={{ __html: preview.html }}
                  />
                </div>

                <div className="rem-preview-box">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="text-[0.8rem] font-bold inline-flex items-center gap-1.5">
                      <Bell size={13} aria-hidden="true" />
                      <span>
                        {candidates.length > 0
                          ? `Found ${candidates.length} action ${candidates.length === 1 ? 'item' : 'items'} — approve to add to Reminders`
                          : 'No explicit deadlines detected in this document'}
                      </span>
                    </span>
                  </div>

                  {candidates.length > 0 && (
                    <div className="flex flex-col gap-1.5 max-h-[160px] overflow-y-auto">
                      {candidates.map((item) => {
                        const schedText = formatScheduleSummary({
                          date: item.date,
                          time: item.time,
                          repeat: 'none'
                        });
                        return (
                          <label
                            key={item.id}
                            className="import-candidate-row"
                          >
                            <input
                              type="checkbox"
                              checked={item.selected}
                              onChange={() => toggleCandidate(item.id)}
                              className="rem-check mt-0.5"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-[0.84rem] font-semibold leading-snug">
                                {item.title}
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap mt-1">
                                {item.tag !== 'General' && (
                                  <span className="rem-tag" data-tag={item.tag}>
                                    {item.tag}
                                  </span>
                                )}
                                {schedText && (
                                  <span className="text-[0.72rem] font-semibold opacity-75">
                                    {schedText}
                                  </span>
                                )}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                  <button
                    type="button"
                    onClick={() => setPreview(null)}
                    className="rem-cancel-btn"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={busyMode === 'saving'}
                    onClick={() => void handleConfirmPrettifiedSave()}
                    className="auth-submit-btn m-0"
                  >
                    <Check size={14} aria-hidden="true" />
                    <span>
                      {candidates.some((c) => c.selected)
                        ? `Save Note & Add ${candidates.filter((c) => c.selected).length} Reminders`
                        : 'Save Prettified Note'}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </m.div>
        </m.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
