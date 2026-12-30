/** Who made this and what happens with the data. For everybody below the list of today, and for a guest also on Home. */
export const Foot = ({ onAbout }: { onAbout: () => void }) => (
  <footer className="home-footer-row">
    <a href="/privacy.html" className="home-privacy-link">Privacy</a>
    <button type="button" onClick={onAbout} className="home-about-btn">
      <img src="/karthik-creator.webp" alt="" aria-hidden="true" loading="lazy" className="home-about-avatar" />
      <span>About the creator</span>
    </button>
    <a href="/why-local-ai.html" className="home-privacy-link">Why our own AI</a>
  </footer>
);
