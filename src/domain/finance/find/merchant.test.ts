import { describe, expect, it } from 'vitest';
import { shopFirst } from '../read/shop';
import examples from './merchant.examples.json';
import { keyOf, kindOfKey, merchantKey, plainName } from './merchant';

type Group = [string, string[]];
const [one, several] = [examples.one as Group[], examples.several as Group[]];

/** Of all pairs of lines of one merchant: how many get the same key? */
function together(groups: Group[]): number {
  let [same, all] = [0, 0];
  for (const [, lines] of groups) lines.forEach((a, index) => lines.slice(index + 1).forEach(b => {
    all++;
    if (merchantKey(a) === merchantKey(b)) same++;
  }));
  return same / all;
}
/** Of all merchants: how many share a key with another one? */
function mixed(groups: Group[]): string[] {
  const owner = new Map<string, string>();
  const clashes: string[] = [];
  for (const [merchant, lines] of groups) for (const key of new Set(lines.map(merchantKey))) {
    const other = owner.get(key);
    if (other && other !== merchant) clashes.push(`${key}: ${other} and ${merchant}`);
    owner.set(key, merchant);
  }
  return clashes;
}

describe('the key of a merchant, on 485 made-up lines in the shapes of many banks', () => {
  it('stays the same whatever the bank puts around the name', () => {
    // 98.5 of 100 when this was written
    expect(together(one)).toBeGreaterThanOrEqual(0.98);
  });
  it('holds most lines together of companies that write themselves in several ways', () => {
    // SWGAS and SOUTHWEST GAS are one company, but only the list of companies can know that
    // 80.7 of 100 when this was written
    expect(together(several)).toBeGreaterThanOrEqual(0.8);
  });
  it('is never the same for two merchants', () => {
    expect(mixed([...one, ...several])).toEqual([]);
  });
  it('knows people, lines of the bank, and lines that name nobody', () => {
    const wrong = (lines: string[], kind: string) => lines.filter(line => kindOfKey(merchantKey(line)) !== kind);
    expect(wrong(examples.people, 'person')).toEqual([]);
    expect(wrong(examples.bank, 'bank')).toEqual([]);
    expect(wrong(examples.nobody, 'nobody')).toEqual([]);
    expect(wrong(one.flatMap(([, lines]) => lines), 'company').length).toBeLessThanOrEqual(2);
  });
});

/** All kinds of payment that `read/shop.ts` knows. Some banks write one of them in front of every shop. */
const KINDS = (
  'POINT OF SALE|POINT OF SALE WITHDRAWAL|POINT OF SALE DEBIT|POINT OF SALE PURCHASE|POINT OF SALE DEPOSIT|' +
  'POINT OF SALE CREDIT|POS|POS WITHDRAWAL|POS DEBIT|POS PURCHASE|POS PURCH|POS TRANSACTION|POS DEPOSIT|POS CREDIT|' +
  'POS REFUND|POS RETURN|POS PURCHASE RETURN|DEBIT CARD|DEBIT CARD PURCHASE|DEBIT CARD WITHDRAWAL|DEBIT CARD DEBIT|' +
  'DEBIT CARD TRANSACTION|DEBIT CARD CREDIT|DEBIT CARD REFUND|DEBIT CARD RETURN|WITHDRAWAL DEBIT CARD|' +
  'RECURRING WITHDRAWAL DEBIT CARD|DEPOSIT DEBIT CARD|CARD PURCHASE|CHECK CARD PURCHASE|CHECKCARD PURCHASE|DEBIT PURCHASE|' +
  'DEBIT PURCHASE VISA|DEBIT PURCHASE RET VISA|VISA PURCHASE|VISA PURCHASE NON PIN|VISA DEBIT|PURCHASE|PURCHASE WITH PIN|' +
  'MERCHANDISE RETURN|ACH|ACH DEBIT|ACH CREDIT|ACH WITHDRAWAL|ACH DEPOSIT|ACH PAYMENT|ACH TRANSACTION|EXTERNAL WITHDRAWAL|' +
  'EXTERNAL DEPOSIT|ELECTRONIC WITHDRAWAL|ELECTRONIC DEPOSIT|ELECTRONIC DEBIT|ELECTRONIC CREDIT|WEB AUTHORIZED PMT|' +
  'PHONE AUTHORIZED PMT|PREAUTHORIZED WITHDRAWAL|PREAUTHORIZED DEPOSIT|PREAUTHORIZED DEBIT|PREAUTHORIZED CREDIT|' +
  'DIRECT DEBIT|DIRECT DEPOSIT|BILL PAY|BILL PAYMENT|ONLINE BILL PAYMENT|WITHDRAWAL BILL PAYMENT|UNASSIGNED'
).split('|');

const same = (...lines: string[]) => expect(new Set(lines.map(merchantKey)).size, lines.map(merchantKey).join(' | ')).toBe(1);
const apart = (...lines: string[]) => expect(new Set(lines.map(merchantKey)).size, lines.map(merchantKey).join(' | ')).toBe(lines.length);

describe('one merchant', () => {
  it('has one key with every mark in front and everything behind', () => {
    same('SQ *STARLITE LANES 0423 AUSTIN TX', 'STARLITE LANES AUSTIN TX 9981', 'TST* STARLITE LANES - AUS AUSTIN TX', 'PAYPAL *STARLITE LANES 402-935-7733 CA',
      'CHECKCARD 0728 STARLITE LANES #0423 AUSTIN TX 24445007209001234567890', 'Card Purchase 07/28 Sq *Starlite Lanes Austin TX Card 1234',
      'POS DEB 0748 12/13/26 36945050 STARLITE LANES AUSTIN TX', 'RECURRING PAYMENT AUTHORIZED ON 09/18 STARLITE LANES AUSTIN TX S301234567890123 CARD 1234',
      'STARLITE LANES DES:PAYMENT ID:123 INDN:JANE DOE CO ID:123456 WEB', 'External Withdrawal STARLITE LANES - WEB PMTS', 'ACH Transaction - STARLITE LANES BILL PAY');
  });
  it('has one key behind every kind of payment, also when money comes back', () => {
    for (const kind of KINDS) {
      expect(shopFirst({ description: kind, memo: 'HARBOR OUTFITTERS' }).description, `${kind} is a kind of payment`).toBe('HARBOR OUTFITTERS');
      for (const shop of ['HARBOR OUTFITTERS', 'STARLITE LANES 0423 AUSTIN TX  12/09', 'SQ *CORNER CUP COFFEE AUSTIN TX', 'TARGET T-1802 AUSTIN TX', 'CEDAR VALLEY ELECTRIC']) {
        for (const line of [`${kind} ${shop}`, `${kind} - ${shop}`, `${kind} 12/09 ${shop}`]) expect(merchantKey(line), line).toBe(merchantKey(shop));
      }
      expect(kindOfKey(merchantKey(kind)), `${kind} alone names no shop`).not.toBe('company');
    }
    apart('Point Of Sale Deposit HARBOR OUTFITTERS', 'Point Of Sale Deposit STARLITE LANES');
  });
  it('keeps a word of the bank that is part of the name', () => {
    same('POS PURCHASE CREDIT KARMA', 'CREDIT KARMA');
    same('ACH DEBIT CREDIT ACCEPTANCE PAYMENT', 'CREDIT ACCEPTANCE');
  });
  it('keeps its key in a town that is not in the list, when a shop number stands before it', () => {
    same('PURCHASE 0802 STARLITE LANES 0423 TINYTOWN TX', 'STARLITE LANES AUSTIN TX');
    same('BUC-EE S #35 TINYTOWN TX  12/13', "BUC-EE'S AUSTIN TX");
  });
  it('keeps a number that belongs to the name, and loses the number of the shop', () => {
    expect(plainName('FOREVER 21 #0234 DALLAS TX')).toBe('Forever 21');
    same('7-ELEVEN 34567 DALLAS TX', '7-ELEVEN 10293 AUSTIN TX');
  });
  it('is not mixed up with others that look alike', () => {
    apart('UBER *TRIP HELP.UBER.COM CA', 'UBER *EATS HELP.UBER.COM CA');
    apart('AMZN Mktp US*2X3AB45C0 Amzn.com/bill WA', 'AMAZON PRIME*7Q5PGGFU2 Amzn.com/bill WA');
    apart('APPLE.COM/BILL 866-712-7753 CA', 'APPLE STORE #R123 AUSTIN TX');
    apart('CITY OF WILMINGTON DISPOSAL', 'CITY OF WILMINGTON PARKING', 'CITY OF AUSTIN UTILITIES 512-494-9400 TX');
    apart('CAPITAL ONE DES:CRCARDPMT ID:3A1B INDN:JANE DOE CO ID:92797 WEB', 'CAPITAL ONE DES:MTG PYMT ID:3A1B INDN:JANE DOE CO ID:92797 WEB', 'CAPITAL ONE AUTO CARPAY 260515 1234567 JANE DOE');
    same('AMZN Mktp US*2X3AB45C0 Amzn.com/bill WA', 'AMAZON MKTPL*RT5WQ1230 Amzn.com/bill WA', 'AMAZON.COM*Z8R46CRDW AMZN.COM/BILL WA');
  });
  it('is something else than a person with the same name', () => {
    apart('Zelle payment to Katherine Walker 12345678901', 'SQ *KATHERINE WALKER AUSTIN TX');
    same('Zelle payment to Katherine Walker 12345678901', 'ZELLE TO WALKER,KATHERINE ON 12/01 REF # RP0XYZ RENT', 'VENMO *KATHERINE WALKER 855-812-4430 NY', 'Online Transfer to KATHERINE WALKER');
  });
  it('gives every check a key of its own, because each pays somebody else', () => {
    apart('CHECK 1234', 'CHECK 1235');
    same('Check #1234', 'CHECK 1234');
  });
  it('never fails, whatever the line is', () => {
    for (const line of ['', '   ', '12345', '***', '#', 'A', '\u00e9\u00e8 \u4e2d\u6587', 'X'.repeat(5000), '* * * *', 'POS', 'TX', '9'.repeat(400), '- - -', 'A '.repeat(2000)]) {
      expect(typeof merchantKey(line)).toBe('string');
      expect(typeof plainName(line)).toBe('string');
    }
    expect(merchantKey('')).toBe('NOBODY');
    expect(plainName('')).toBe('No name');
  });
});

describe('the name for a person to read', () => {
  it.each([
    ['SQ *STARLITE LANES 0423 AUSTIN TX', 'Starlite Lanes'], ['CHECKCARD 0728 CVS/PHARMACY #01234 AUSTIN TX', 'CVS/Pharmacy'], ['BMW FINANCIAL DES:PAYMENT ID:1 INDN:J CO ID:2 PPD', 'BMW Financial'],
    ['NETFLIX.COM 866-579-7172 CA', 'Netflix'], ['Zelle payment to WALKER,KATHERINE 1TE0XYZ', 'Katherine Walker'], ['MONTHLY SERVICE FEE', 'Bank fee'], ['ATM WITHDRAWAL 5063 03/15 5066 HIGHLAND PKWY BOZEMAN MT', 'ATM withdrawal'],
    ['Online Transfer to SAV ...1234 transaction#: 12345 12/01', 'Transfer between own accounts'], ['CHECK 1234', 'Check 1234'], ['MOBILE DEPOSIT', 'Deposit'], ['WAL-MART #1234', 'Wal-Mart'], ['TRADER JOE S #452 AUSTIN TX  12/31', "Trader Joe's"], ['AT&T *PAYMENT 800-288-2020 TX', 'AT&T']
  ])('%s', (line, name) => expect(plainName(line)).toBe(name));
});

describe('keyOf', () => {
  it('counts a line by its company when somebody knows it', () => {
    expect(keyOf({ description: 'WM SUPERC 1234', company: 'Walmart' })).toBe(keyOf({ description: 'WAL-MART #99' }));
    expect(keyOf({ description: 'NETFLIX.COM 866-579-7172 CA', company: 'Netflix' })).toBe(merchantKey('NETFLIX.COM'));
  });
  it('notices when the company of the same line changes', () => {
    const row: { description: string; company?: string } = { description: 'SQ *STARLITE LANES' };
    expect(keyOf(row)).toBe('STARLITELANES');
    row.company = 'Moonlight Bowling';
    expect(keyOf(row)).toBe('MOONLIGHTBOWLI');
  });
});
