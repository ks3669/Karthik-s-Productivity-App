import type { Cents, Guess } from '../../../domain/finance/types';
import { PERSON_PAID } from './companies';
import { LONGEST_LINE, key } from './text';

/**
 * Who takes money for visas, green cards and citizenship: the offices of the states, and the visa centres that work for
 * them. The reader never learned this category, so their own words on the line decide and no model is asked. All words are
 * in the spelling of `key`: capital letters, and no signs but the gaps between words.
 *
 * A word is only here when it means nothing else. So these never count alone: VISA (the card), PASSPORT, DHS (also the
 * human services of a state), ICE, CBP (also customs duties), ESTA (also half of an estate), IMMIGRATION (also every
 * lawyer for it), and the number of a form (I-94 is also a motorway).
 */
interface Office {
  name: string;
  words: RegExp;
  /** It also pays salaries or help, so money from it is a fee that came back only when the line says so. */
  paysToo?: boolean;
}

const OFFICES: Office[] = [
  { name: 'IRCC', words: /\bIRCC\b|\bCIC (?:ONLINE|EN LIGNE|EAPPS)\b|\bCITIZENSHIP (?:AND )?IMMIGRATION CANADA\b/ },
  // Where nothing else begins like it, a word has no end here: some banks write the city right behind it, as in
  // 'USCISGARLAND TX', or cut a long name off.
  { name: 'USCIS', words: /\bUSCIS|\bCITIZENSHIP (?:AND )?IMM/ },
  { name: 'SEVIS I-901', words: /\bSEVIS|\bI901\b|\bI 901 (?:[A-Z]+ )?FEE\b|\bUS STUDENT AND EV\b|\bFMJFEE(?:COM)?\b/ },
  { name: 'ESTA', words: /\b(?:US ?CUSTOMS|CBP|DHS) ESTA\b|\bESTA APPL\b/ },
  { name: 'EVUS', words: /\bEVUS\b/ },
  { name: 'I-94', words: /\b(?:US ?CUSTOMS|CBP) I ?94\b/ },
  { name: 'National Visa Center', words: /\bNVC (?:[A-Z]+ ){0,2}FEE\b/ },
  { name: 'US Department of State', words: /\bUSTRAVELDOCS(?:COM)?\b|\bMRV FEE\b/ },
  { name: 'US Immigration Court', words: /\bEOIR\b|\bIMMIGRATION COURT\b/ },
  // A fee of USCIS that the bank takes from an account has this name. Firms for alarms are called 'Homeland Security' too.
  { name: 'US Department of Homeland Security', words: /\bDEP(?:T|ARTMENT) (?:OF )?HOMELAND|\bUS HOMELAND SEC/, paysToo: true },
  { name: 'UK Visas and Immigration', words: /\bUKVI(?:\d[A-Z\d]*)?\b|\bIMMIGRATION HEALTH SURCHARGE\b/ },
  { name: 'Australian Home Affairs', words: /\bHOME AFFAIRS ONLINE\b|\bDEP(?:T|ARTMENT) OF HOME AFFAIRS\b/ },
  { name: 'Immigration New Zealand', words: /\bNZETA\b|\bIMMIGRATION (?:NEW ZEALAND|NZ)\b/ },
  { name: 'VFS Global', words: /\bVFS ?GLOBAL|\bVFS SERVICES\b/, paysToo: true },
  { name: 'TLScontact', words: /\bTLS ?CONTACT(?:COM)?\b/, paysToo: true },
  { name: 'BLS International', words: /\bBLS (?:INTERNATIONAL|INTL)\b/, paysToo: true },
  { name: 'CKGS', words: /\bCKGS\b|\bCOX AND KINGS GLOBAL\b/, paysToo: true },
  { name: 'CGI Federal', words: /\bCGI FEDERAL\b/, paysToo: true }
];

/** Who works around such an office, and what else the same offices do: lawyers, doctors, translators, passports, fast lanes at airports. */
const SOMEBODY_ELSE = new RegExp(`\\b(?:${[
  'LAW', 'LAWYERS?', 'LEGAL', 'ATTORNEYS?', 'ATTY', 'ABOGAD[AO]S?', 'CONSULT(?:ING|ANTS?)', 'TRANSLAT(?:IONS?|ORS?)', 'MEDICAL', 'EXAMS?', 'CLINIC', 'PHOTOS?',
  'PASSPORTS?', 'TRUSTED ?TRAVELER', 'GLOBAL ENTRY', 'NEXUS', 'SENTRI', 'TSA', 'PRECHECK', 'FEMA'
].join('|')})\\b`);

/** The bank's own fee for paying such an office begins like this, and the name of the office follows. */
const BANKS_FEE = /^(?:FEE |CHARGE )?(?:(?:FOREIGN|INTL|INTERNATIONAL) (?:[A-Z]+ ){0,2}FEE|(?:CASH ADVANCE|RETURNED ITEM|NSF|OVERDRAFT|STOP PAYMENT) FEE|(?:PURCHASE )?INTEREST CHARGED?)\b/;

const CAME_BACK = /\b(?:REFUND|RETURN|REVERSAL|CREDIT VOUCHER|(?:POS|POINT OF SALE|DEBIT CARD) (?:DEPOSIT|CREDIT))\b/;
const PAY = /\b(?:PAYROLL|SALARY|WAGES?|DIR(?:ECT)? DEP|DEPOSIT|FED SAL|TREAS)\b/;

/** The guess for a line of such an office: money it took, or a fee that came back. Nothing for every other line. */
export function immigrationLine(description: string, amount: Cents): Guess | null {
  const text = key(description.slice(0, LONGEST_LINE));
  const office = OFFICES.find(({ words }) => words.test(text));
  if (!office || SOMEBODY_ELSE.test(text) || BANKS_FEE.test(text) || PERSON_PAID.test(text)) return null;
  if (amount > 0 && !CAME_BACK.test(text) && (office.paysToo || PAY.test(text))) return null;
  return { company: office.name, companyBy: 'rule', category: 'Immigration', categoryBy: 'rule' };
}
