import { describe, expect, it } from 'vitest';
import examples from './merchant.examples.json';
import { line } from './madeUp.test.help';
import { findSeries, nameToShare } from './index';

const shared = (description: string, company?: string) => nameToShare({ description, ...(company ? { company } : {}) });

describe('the name that may leave Finance', () => {
  it('is the company when somebody knows it, also with a number in its name', () => {
    expect(shared('24 HOUR FITNESS USA 800-432-6348 CA', '24 Hour Fitness')).toBe('24 Hour Fitness');
    expect(shared('ACME UTIL ACCT 12345678 AUTOPAY', 'Acme Utilities')).toBe('Acme Utilities');
  });
  it('is what the bank wrote about the company, without any number', () => {
    const wanted: Record<string, string> = {
      'ACME UTIL ACCT 12345678 AUTOPAY': 'Acme Util',
      'ACME UTIL AUTOPAY ACCT 12345678 AUTOPAY': 'Acme Util',
      'ACH DEBIT ACME UTIL ACCT 12345678 AUTOPAY': 'Acme Util',
      'ACME UTIL ACCT 1234 5678 9012 WEB PMTS': 'Acme Util',
      'ACME UTIL DES:AUTOPAY ID:12345678 INDN:JANE DOE CO ID:123456 PPD': 'Acme Util',
      'ACME 12345678 UTIL': 'Acme Util',
      'ACME-12345678': 'Payment',
      'PAYPAL INST XFER ACCT 12345678 AUTOPAY': 'Payment',
      'ACME UTIL １２３４５６７８': 'Acme Util',
      'ACME UTIL ١٢٣٤٥٦٧٨': 'Acme Util',
      'JANE.DOE@MAIL.EXAMPLE ACME UTIL': 'Acme Util',
      'TST* THE SALTY ANCHOR AUSTIN TX': 'The Salty Anchor',
      'H-E-B #423 AUSTIN TX': 'H-E-B',
      'MONTHLY SERVICE FEE': 'Bank fee'
    };
    for (const [description, name] of Object.entries(wanted)) expect(shared(description), description).toBe(name);
  });
  it('is only the word Payment when the line names nobody, or a person', () => {
    for (const description of ['000123456789', '', '   ', '****1234', 'CHECK 1043', 'DEPOSIT', 'WIRE OUT 20261112 REF 9981', 'WITHDRAWAL 0012345678',
      'Zelle payment to Katherine Walker 1TE0XYZ', 'VENMO *KATHERINE WALKER', 'ONLINE TRANSFER TO KATHERINE WALKER']) expect(shared(description), description).toBe('Payment');
  });
  it('follows the same rule for a charge that comes back', () => {
    const months = ['2026-09-14', '2026-10-14', '2026-11-16', '2026-12-14'];
    const nameOf = (description: string, company?: string) => {
      const [series, ...more] = findSeries(months.map(day => line(day, description, -2499, 'Bills & Utilities', company ? { company } : {})), '2026-12-31');
      expect(more).toEqual([]);
      return nameToShare(series!);
    };
    expect(nameOf('ACME UTIL ACCT 12345678 AUTOPAY')).toBe('Acme Util');
    expect(nameOf('24 HOUR FITNESS USA 800-432-6348 CA', '24 Hour Fitness')).toBe('24 Hour Fitness');
    expect(nameOf('Zelle payment to Katherine Walker')).toBe('Payment');
    // a series without the company, as a test or an older part of the app may write it
    expect(nameToShare({ key: 'ACMEUTIL', name: 'Acme Util Acct 12345678' })).toBe('Acme Util');
  });
  it('never holds a digit, on 485 made-up lines with a number of an account put in at every place', () => {
    const lines = [...examples.one, ...examples.several].flatMap(group => group[1] as string[]);
    expect(lines.length).toBeGreaterThan(400);
    for (const description of lines) {
      const words = description.split(' ');
      const all = [description, ...words.map((_, at) => [...words.slice(0, at), 'ACCT 000123456789', ...words.slice(at)].join(' ')),
        `${description} 000123456789`, `${description} ACCT 000123456789 AUTOPAY`, `${description} ACCT 0001 2345 6789 BILL PAY`];
      for (const text of all) {
        const name = shared(text);
        expect(name, text).toMatch(/^[^\p{N}@]+$/u);
        expect(name.trim(), text).not.toBe('');
      }
    }
  });
});
