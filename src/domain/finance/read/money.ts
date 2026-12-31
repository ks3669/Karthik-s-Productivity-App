import type { Cents } from '../types';

/** An amount of a file. `said` is there when letters behind the number tell the way the money went (CR, DR). */
export interface Money {
  cents: Cents;
  said?: 'in' | 'out';
}

/** A cell that stands for "nothing here". */
export const isBlank = (text: string) => /^(?:[-–—]*|n\/a)$/i.test(text.trim());

/**
 * The digits before and behind the point, or nothing when this is no number. '1,234.5' and '1.234,50' are both
 * understood. '1,234' is a thousand and more, because banks here never leave out the cents behind a comma.
 */
function wholeAndPart(number: string): [string, string] | undefined {
  let plain = number;
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d*)?$/.test(number)) plain = number.replaceAll(',', '');
  else if (/^\d{1,3}(?:\.\d{3})*,\d{1,2}$/.test(number) || /^\d+,\d{1,2}$/.test(number)) plain = number.replaceAll('.', '').replace(',', '.');
  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(plain)) return undefined;
  const [whole = '', part = ''] = plain.split('.');
  return [whole.replace(/^0+/, ''), part];
}

/**
 * Reads '$1,234.50', '(12.00)', '12.00-', '- $5', '45.10 CR' into whole cents. It moves digits around and never
 * counts with decimals, so no cent gets lost. More than two places are fine as long as they are zeros.
 */
export function readMoney(text: string): Money | undefined {
  let rest = text.trim().toUpperCase();
  if (!rest || rest.length > 40) return undefined;
  const letters = /(CR|DR)\.?$/.exec(rest);
  if (letters) rest = rest.slice(0, letters.index);
  rest = rest.replace(/USD|US\$|[$\s]/g, '').replace(/[−–]/g, '-');
  let minus = false;
  if (rest.startsWith('(') && rest.endsWith(')')) {
    minus = true;
    rest = rest.slice(1, -1);
  }
  const parts = /^([-+]?)([\d.,]+)([-+]?)$/.exec(rest);
  if (!parts || (parts[1] && parts[3])) return undefined;
  if (parts[1] === '-' || parts[3] === '-') minus = true;
  const digits = wholeAndPart(parts[2] ?? '');
  if (!digits) return undefined;
  const [whole, part] = digits;
  if (whole.length > 12 || !/^0*$/.test(part.slice(2))) return undefined;
  const cents = Number(whole + part.slice(0, 2).padEnd(2, '0'));
  if (letters) return letters[1] === 'DR' ? { cents: below(cents), said: 'out' } : { cents, said: 'in' };
  return { cents: minus ? below(cents) : cents };
}

/** The same amount as money out. Zero stays zero: there is no "minus zero" dollars. */
export const below = (cents: Cents): Cents => (cents === 0 ? 0 : -Math.abs(cents));
