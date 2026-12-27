import { useEffect } from 'react';
import { useAuth } from '../../core/auth/AuthContext';
import { PageHeader } from '../../core/ui/PageHeader';
import './about.css';

export function AboutPage({ onBackHome }: { onBackHome: () => void }) {
  const { status, openAuthModal } = useAuth();

  useEffect(() => {
    document.title = 'About the creator | Productivity Hub';
  }, []);

  return (
    <section className="page about" aria-label="About the creator">
      <PageHeader title="About" back={{ label: 'Home', onClick: onBackHome }} />

      <div className="about-who">
        <img
          src="/karthik-creator.webp"
          alt="Karthik Srivathsan Sekar, creator of Productivity Hub"
          width={72}
          height={72}
        />
        <div>
          <h2>Karthik Srivathsan Sekar</h2>
          <p className="hint">Creator &amp; Maintainer</p>
        </div>
      </div>

      <blockquote className="about-words">
        Hi! I&apos;m Karthik Srivathsan Sekar, the creator of Productivity Hub. My primary
        motivation for building this tool was to stop procrastinating and actually get stuff done! If
        you enjoy using it, please feel free to create an account and explore every feature. Account
        permissions control access to your synced workspace. The ideas and decisions are mine, and most
        of the code was written with AI: Claude, Codex and Antigravity helped me build it. I&apos;m keeping
        this project open source so builders everywhere can contribute, and hopefully help hundreds of
        people get stuff done.
      </blockquote>

      <p className="hint about-labels">
        <span>Account-based access</span>
        <span>100% open source</span>
      </p>
      <div className="flex flex-wrap gap-2">
        <a
          href="https://github.com/ks3669/Karthik-s-Productivity-App"
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-primary"
        >
          View &amp; Contribute on GitHub
        </a>
        {status !== 'authenticated' && (
          <button type="button" onClick={() => openAuthModal('signup')} className="btn">
            Create a free account
          </button>
        )}
      </div>
    </section>
  );
}
