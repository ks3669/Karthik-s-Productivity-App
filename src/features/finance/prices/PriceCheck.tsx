import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Stretch, Transaction } from '../../../domain/finance/types';
import { ALL, pick, type Only } from '../shown';
import { useGoesOn } from '../useGoesOn';
import { companyOf } from './company';
import type { Ask, Offer } from './types';
import { usePrices, type Look } from './usePrices';
import { groupWords, linkWords, lookingWords, nothingWords, readWords, siteIn, untilNextWords } from './words';
import './prices.css';

interface PriceCheckProps {
  rows: readonly Transaction[];
  stretch: Stretch;
  /** What the list of lines is about right now. */
  only: Only | null;
}

/**
 * Below the heading of one company's lines: a button that looks on the company's own pages for a lower price for a group
 * of people. Nothing when the lines are about anything else. What somebody searches within those lines does not count.
 */
export function PriceCheck({ rows, stretch, only }: PriceCheckProps) {
  const name = useMemo(
    () => (only?.by === 'merchant' || only?.by === 'rows' ? companyOf(pick(rows, stretch, { ...ALL, only })) : null),
    [rows, stretch, only]
  );
  return name && <OfCompany key={name} name={name} />;
}

/** The site's own words, its button to open the page, and two quiet ones. No model has decided anything, so there are no stars. */
function OfCompany({ name }: { name: string }) {
  const { look, ask, again, notTheirs } = usePrices(name);
  const whole = useRef<HTMLDivElement>(null);
  const goesOn = useGoesOn();
  const about = useId();
  // Every button goes away with its answer. The keyboard waits at this part, so the next key goes on with what has come.
  const andOn = (answer: () => void) => () => {
    answer();
    goesOn(() => whole.current);
  };
  const quiet = (...wanted: Array<'again' | 'notTheirs'>) => (
    <div className="finance-price-quiet">
      {wanted.includes('again') && <button type="button" className="btn btn-ghost" onClick={andOn(again)}>Look again</button>}
      {wanted.includes('notTheirs') && <button type="button" className="btn btn-ghost" onClick={andOn(notTheirs)}>Not their site</button>}
    </div>
  );

  return (
    <div ref={whole} className="finance-price" role="group" aria-label={`A lower price at ${name}`} tabIndex={-1}>
      {look.state === 'before' && (
        <div className="finance-price-line">
          <button type="button" className="btn" aria-describedby={about} onClick={andOn(() => ask({ name }))}>Look for a lower price</button>
          <p id={about} className="finance-quiet">Only the name “{name}” leaves this device.</p>
        </div>
      )}
      {/* Outside of what is read out, or a screen reader would say all of it again with every minute. */}
      {'read' in look && <WhenRead site={look.site} read={look.read} />}
      <div role="status">
        <Answered look={look} name={name} quiet={quiet} />
      </div>
      {look.state === 'no-site' && <TheirAddress name={name} onAsk={(next) => andOn(() => ask(next))()} />}
    </div>
  );
}

interface AnsweredProps {
  look: Look;
  name: string;
  quiet: (...wanted: Array<'again' | 'notTheirs'>) => ReactNode;
}

function Answered({ look, name, quiet }: AnsweredProps) {
  switch (look.state) {
    case 'before': return null;
    case 'looking': return <p className="finance-quiet finance-price-line">{lookingWords(name)}</p>;
    case 'found': {
      const isOne = look.offers.length === 1;
      return (
        <>
          {look.offers.map((offer, at) => <OneOffer key={at} offer={offer}>{isOne && quiet('again', 'notTheirs')}</OneOffer>)}
          {!isOne && <div className="finance-price-answers">{quiet('again', 'notTheirs')}</div>}
        </>
      );
    }
    case 'nothing':
      return (
        <>
          <p className="finance-price-said">{nothingWords(look.pages)}</p>
          <div className="finance-price-answers">{quiet('again', 'notTheirs')}</div>
        </>
      );
    case 'refuses':
    case 'unreadable':
      return (
        <>
          <p className="finance-price-line">
            {look.state === 'refuses' ? `${look.site} does not allow programs to read its pages.` : `The pages of ${look.site} can only be read in a browser.`}
          </p>
          <div className="finance-price-answers is-short">
            <OpenPage link={`https://${look.site}/`} />
            {quiet('notTheirs')}
          </div>
        </>
      );
    case 'no-site': return <p className="finance-price-line">No website was found for “{name}”.</p>;
    case 'later':
    case 'failed':
      return (
        <>
          <p className="finance-quiet finance-price-line">
            {look.state === 'later' ? 'Too many checks right now. Try again in a few minutes.' : 'The check did not get through.'}
          </p>
          <div className="finance-price-answers">{quiet('again')}</div>
        </>
      );
  }
}

/** What the site itself says to one group of people, in quotes and unchanged. */
const OneOffer = ({ offer: { groups, said, terms, link }, children }: { offer: Offer; children: ReactNode }) => (
  <div className="finance-price-offer">
    <h3>{groupWords(groups)}</h3>
    <p className="finance-price-said">“{said}”</p>
    {terms && <p className="finance-quiet finance-price-terms">Their terms: “{terms}”</p>}
    <div className="finance-price-answers">
      <OpenPage link={link} />
      {children}
    </div>
  </div>
);

/** Opens beside the app. The other site is not told where somebody comes from. */
const OpenPage = ({ link }: { link: string }) => (
  <a className="btn finance-price-open" href={link} target="_blank" rel="noopener noreferrer">
    <span>Open {linkWords(link)}</span>
  </a>
);

/** When the pages were read. It goes on counting while somebody looks at it. */
function WhenRead({ site, read }: { site: string; read: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setTimeout(() => setNow(Date.now()), untilNextWords(read, Date.now()));
    return () => clearTimeout(timer);
  }, [read, now]);
  return <p className="finance-quiet finance-price-line">{site}, {readWords(read, now)}</p>;
}

/** For a company whose website was not found. Only the bare name of the site leaves, whatever was typed or pasted. */
function TheirAddress({ name, onAsk }: { name: string; onAsk: (ask: Ask) => void }) {
  const [typed, setTyped] = useState('');
  const [isWrong, setIsWrong] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const about = useId();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const site = siteIn(typed);
        if (site) return onAsk({ site });
        // What is no address is not sent. Whoever has pressed too early goes on typing.
        setIsWrong(typed.trim() !== '');
        field.current?.focus();
      }}
    >
      <div className="finance-price-line">
        <input
          ref={field}
          className="field finance-price-field"
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="go"
          maxLength={300}
          placeholder="Their web address"
          aria-label={`The web address of ${name}`}
          aria-describedby={about}
          aria-invalid={isWrong}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setIsWrong(false);
          }}
        />
        <button type="submit" className="btn">Read it</button>
      </div>
      <div id={about}>
        <div role="status">{isWrong && <p className="finance-quiet">That is not a web address.</p>}</div>
        {!isWrong && <p className="finance-quiet">Only that address leaves this device.</p>}
      </div>
    </form>
  );
}
