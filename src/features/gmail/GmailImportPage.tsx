import { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Upload
} from 'lucide-react';
import { m } from 'motion/react';
import { useAuth } from '../../core/auth/AuthContext';
import { BackButton } from '../../core/ui/BackButton';
import { useEmailReview } from './useEmailReview';
import { createSampleGmailFile } from './utils/sampleGmail';

const GUIDE_STEPS = [
  {
    step: 1,
    numeral: '01',
    title: 'Select only "Mail" in Google Takeout',
    body: 'Visit takeout.google.com, click "Deselect all", scroll down, and check only the "Mail" box so you download strictly your email archive.',
    image: '/guides/gmail-step-1.webp',
    alt: 'Google Takeout step 1 showing Deselect all clicked and only Mail selected'
  },
  {
    step: 2,
    numeral: '02',
    title: 'Export once as a .zip archive',
    body: 'Click Next step, choose "Export once" and ".zip", download your export, and drop the .zip or .mbox file directly below.',
    image: '/guides/gmail-step-2.webp',
    alt: 'Google Takeout step 2 export settings and .mbox file inside folder'
  },
  {
    step: 3,
    numeral: '03',
    title: 'Local scan turns last week into reminders',
    body: 'We filter out spam, newsletters, and old threads in browser memory, turn real deadlines into reviewable reminders, and erase raw email data.',
    image: '/guides/gmail-step-3.webp',
    alt: 'Step 3 diagram showing Gmail file filtered to Last 7 Days and turned into reminders'
  }
];

export function GmailImportPage({
  onBackHome,
  onOpenReminders
}: {
  onBackHome: () => void;
  onOpenReminders: () => void;
}) {
  const { status, openAuthModal } = useAuth();
  const { reviewState, runGmailFileImport, cancelScan } = useEmailReview();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadSectionRef = useRef<HTMLDivElement | null>(null);

  const [windowDays, setWindowDays] = useState<7 | 14>(7);
  const [dragOver, setDragOver] = useState(false);

  const isAuthenticated = status === 'authenticated';

  const handleSelectedFile = async (file: File | undefined) => {
    if (!file || !isAuthenticated || reviewState.status === 'scanning') return;
    await runGmailFileImport(file, windowDays);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  return (
    <m.section
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.13, ease: 'easeOut' }}
      className="w-full flex flex-col items-center"
      aria-label="Gmail Upload Service"
    >
      <div className="service-shell settings-shell">
        <div className="flex items-center justify-between gap-3 mb-5 flex-wrap">
          <div className="flex items-center gap-3">
            <BackButton label="Home" onClick={onBackHome} />
            <h1 className="service-heading text-[1.45rem] font-bold text-white tracking-tight inline-flex items-center gap-2">
              <Mail size={20} aria-hidden="true" />
              <span>Gmail Import</span>
            </h1>
          </div>

          <button
            type="button"
            onClick={onOpenReminders}
            className="service-stat-pill cursor-pointer inline-flex items-center gap-1.5 hover:brightness-110"
          >
            <span>
              {reviewState.items.length > 0
                ? `${reviewState.items.length} ready in Reminders →`
                : 'Open Reminders →'}
            </span>
          </button>
        </div>

        <div className="settings-grid">
          {/* Apple-Style Vertical Scroll Walkthrough */}
          <div className="settings-card gmail-story-card">
            <div className="flex items-center justify-between gap-3 mb-5 flex-wrap">
              <div>
                <h2 className="settings-card-title">How to export &amp; import your Gmail</h2>
                <p className="settings-card-sub mb-0">
                  Scroll down through the 3 quick steps below, then upload your file at the end.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <a
                  href="https://takeout.google.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="doc-tool-btn inline-flex items-center gap-1.5 no-underline"
                >
                  <span>Open Google Takeout</span>
                  <ExternalLink size={12} aria-hidden="true" />
                </a>
                <button
                  type="button"
                  onClick={() =>
                    uploadSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }
                  className="doc-tool-btn inline-flex items-center gap-1"
                >
                  <span>Skip to Upload</span>
                  <ArrowDown size={12} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="gmail-scroll-story">
              {GUIDE_STEPS.map((step, index) => (
                <m.article
                  key={step.step}
                  initial={{ opacity: 0, y: 24, scale: 0.985 }}
                  whileInView={{ opacity: 1, y: 0, scale: 1 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
                  className={`gmail-story-step${index % 2 === 1 ? ' is-reversed' : ''}`}
                >
                  <div className="gmail-story-copy">
                    <div className="gmail-story-numeral" aria-hidden="true">
                      {step.numeral}
                    </div>
                    <div className="gmail-story-eyebrow">Step {step.step} of {GUIDE_STEPS.length}</div>
                    <h3 className="gmail-story-title">{step.title}</h3>
                    <p className="gmail-story-body">{step.body}</p>
                  </div>

                  <div className="gmail-guide-frame gmail-story-media">
                    <img
                      src={step.image}
                      alt={step.alt}
                      className="gmail-guide-img"
                      width={1344}
                      height={756}
                      loading="lazy"
                      decoding="async"
                    />
                  </div>
                </m.article>
              ))}
            </div>
          </div>

          {/* Registered-only Upload & Live Review Box */}
          <div ref={uploadSectionRef} id="gmail-upload-zone" className="settings-card">
            {!isAuthenticated ? (
              <div className="flex flex-col items-center text-center py-5 px-3 gap-3">
                <span className="service-icon">
                  <Lock size={20} aria-hidden="true" />
                </span>
                <div>
                  <h2 className="settings-card-title">Sign in required for Gmail Import</h2>
                  <p className="settings-card-sub max-w-[460px] mb-0">
                    Gmail extraction runs only for registered, signed-in accounts so your reviewed
                    reminders stay private and sync across your devices.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openAuthModal('signin')}
                  className="btn-primary px-5 py-2.5 rounded-xl font-bold text-[0.88rem] cursor-pointer"
                >
                  Sign In or Create Account
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
                  <div>
                    <h2 className="settings-card-title inline-flex items-center gap-1.5">
                      <Sparkles size={16} aria-hidden="true" />
                      <span>Upload Your Gmail File</span>
                    </h2>
                    <p className="settings-card-sub mb-0">
                      The app filters your file locally. Selected subjects, senders, dates and
                      short excerpts may be sent to the AI service to suggest reminders.
                    </p>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      disabled={reviewState.status === 'scanning'}
                      onClick={() => void handleSelectedFile(createSampleGmailFile())}
                      className="doc-tool-btn inline-flex items-center gap-1"
                      title="Test the Gmail filter & Review Queue with fake sample emails ($0)"
                    >
                      <Sparkles size={12} aria-hidden="true" />
                      <span>Test with Sample Emails</span>
                    </button>

                    <label className="text-[0.78rem] font-bold inline-flex items-center gap-1.5">
                      <span>Window:</span>
                      <select
                        aria-label="Email scan window"
                        value={windowDays}
                        disabled={reviewState.status === 'scanning'}
                        onChange={(e) => setWindowDays(Number(e.target.value) === 14 ? 14 : 7)}
                        className="settings-select"
                      >
                        <option value={7}>Last 7 days (Recommended)</option>
                        <option value={14}>Last 14 days</option>
                      </select>
                    </label>
                  </div>
                </div>

                {reviewState.status === 'scanning' ? (
                  <div className="gmail-status-box is-scanning" role="status" aria-live="polite">
                    <RefreshCw size={22} className="animate-spin shrink-0" aria-hidden="true" />
                    <div className="flex-1 min-w-[200px]">
                      <div className="font-extrabold text-[0.92rem]">
                        Your mails are getting reviewed and will be turned into scheduled actionable reminders
                      </div>
                      <p className="text-[0.79rem] opacity-80 mt-1 mb-0">
                        Cleaning spam, newsletters &amp; old messages locally before extracting your
                        action items. You can head to Reminders anytime — your review list will appear there.
                      </p>
                    </div>
                    <button type="button" className="doc-tool-btn" onClick={cancelScan}>Cancel scan</button>
                    <button
                      type="button"
                      onClick={onOpenReminders}
                      className="doc-tool-btn inline-flex items-center gap-1 shrink-0"
                    >
                      <span>Open Reminders</span>
                      <ArrowRight size={13} aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => fileInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOver(true);
                    }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOver(false);
                      void handleSelectedFile(e.dataTransfer.files?.[0]);
                    }}
                    className={`import-dropzone${dragOver ? ' is-drag' : ''}`}
                  >
                    <Upload size={22} className="mx-auto mb-2 opacity-75" aria-hidden="true" />
                    <div className="font-bold text-[0.9rem]">
                      Drop your <code>.mbox</code>, <code>.eml</code>, or Takeout <code>.zip</code>{' '}
                      here, or click to choose
                    </div>
                    <div className="text-[0.76rem] opacity-75 mt-1">
                      ZIP limit of 2,000 entries and 64 MiB of expanded mail. Larger exports can use .mbox directly.
                    </div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".mbox,.eml,.zip"
                      className="hidden"
                      onChange={(e) => void handleSelectedFile(e.target.files?.[0])}
                    />
                  </div>
                )}

                {reviewState.status === 'error' && reviewState.error && (
                  <div className="mt-3 p-3 rounded-xl bg-[#fdf0f1] border border-[#efc4c8] text-[#9e212b] text-[0.82rem] font-semibold">
                    {reviewState.error}
                  </div>
                )}

                {reviewState.status === 'ready' && (
                  <div className="gmail-status-box mt-4">
                    <CheckCircle2 size={20} className="shrink-0" aria-hidden="true" />
                    <div className="flex-1 min-w-[200px]">
                      <div className="font-extrabold text-[0.88rem]">
                        Review complete — {reviewState.items.length}{' '}
                        {reviewState.items.length === 1 ? 'reminder' : 'reminders'} ready for your
                        approval
                      </div>
                      <p className="text-[0.76rem] opacity-80 mt-0.5 mb-0">
                        Scanned {reviewState.scannedTotal} total · {reviewState.recentCount} from last{' '}
                        {reviewState.windowDays}d · {reviewState.filteredCount} actionable emails
                        reviewed
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenReminders}
                      className="btn-primary px-4 py-2 rounded-xl font-bold text-[0.82rem] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <span>Review in Reminders</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  </div>
                )}

                <div className="flex items-center gap-2 mt-3 text-[0.75rem] opacity-75">
                  <ShieldCheck size={14} aria-hidden="true" />
                  <span>
                    Review suggestions before adding them to Reminders. The review queue syncs with your account.
                  </span>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </m.section>
  );
}
