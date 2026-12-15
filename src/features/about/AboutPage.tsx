import { useEffect } from 'react';
import { Code2, ExternalLink, Lock, Sparkles, UserPlus } from 'lucide-react';
import { m } from 'motion/react';
import { useAuth } from '../../core/auth/AuthContext';
import { BackButton } from '../../core/ui/BackButton';

export function AboutPage({ onBackHome }: { onBackHome: () => void }) {
  const { status, openAuthModal } = useAuth();

  useEffect(() => {
    document.title = 'About the Creator — Productivity Hub';
  }, []);

  return (
    <m.section
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.14, ease: 'easeOut' }}
      className="w-full flex flex-col items-center"
      aria-label="About the Creator"
    >
      <div className="service-shell about-shell">
        <div className="service-topbar">
          <BackButton onClick={onBackHome} />
          <div className="service-title-group">
            <h1 className="service-heading">About the Creator</h1>
            <p className="service-subheading">Why Productivity Hub was built</p>
          </div>
          <span className="service-stat-pill">Open Source</span>
        </div>

        <article className="about-card">
          <div className="about-hero">
            <div className="about-avatar-ring">
              <img
                src="/karthik-creator.jpg"
                alt="Karthik Srivathsan Sekar, creator of Productivity Hub"
                className="about-avatar-img"
              />
            </div>

            <div className="about-role-badge">
              <Sparkles size={12} aria-hidden="true" />
              <span>Creator &amp; Maintainer</span>
            </div>
          </div>

          <blockquote className="about-quote-box">
            <p className="about-story-italic">
              &ldquo;Hi! I&apos;m{' '}
              <strong className="about-creator-name-inline">Karthik Srivathsan Sekar</strong>,
              the creator of Productivity Hub. My primary motivation for building this tool was to
              stop procrastinating and actually get stuff done! If you enjoy using it, please feel
              free to create an account and explore every feature. Your workspace data is
              protected and encrypted, and I&apos;m keeping this project open source so builders
              everywhere can contribute—and hopefully help hundreds of people get stuff done.&rdquo;
            </p>
          </blockquote>

          <div className="about-pillars">
            <span className="about-pill">
              <Lock size={13} aria-hidden="true" />
              <span>Protected &amp; Encrypted Data</span>
            </span>
            <span className="about-pill">
              <Code2 size={13} aria-hidden="true" />
              <span>100% Open Source</span>
            </span>
          </div>

          <div className="about-actions">
            <a
              href="https://github.com/ks3669/Karthik-s-Productivity-App"
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary about-action-link"
            >
              <Code2 size={15} aria-hidden="true" />
              <span>View &amp; Contribute on GitHub</span>
              <ExternalLink size={13} aria-hidden="true" />
            </a>

            {status !== 'authenticated' ? (
              <button
                type="button"
                onClick={() => openAuthModal('signup')}
                className="doc-tool-btn inline-flex items-center gap-1.5"
              >
                <UserPlus size={14} aria-hidden="true" />
                <span>Create Free Account</span>
              </button>
            ) : (
              <button type="button" onClick={onBackHome} className="doc-tool-btn">
                Back to Hub
              </button>
            )}
          </div>
        </article>
      </div>
    </m.section>
  );
}
