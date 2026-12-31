import { describe, expect, it } from 'vitest';
import { bankLine } from './bankLines';

describe('the bank\'s own lines', () => {
  it.each([
    ['MONTHLY SERVICE FEE', -1200, 'Fees & Interest'],
    ['Fee - OVERDRAFT ITEM FEE FOR ACTIVITY OF 05-14', -3500, 'Fees & Interest'],
    ['NON-CHASE ATM FEE-WITH', -300, 'Fees & Interest'],
    ['LATE FEE - 03/13 PAYMENT PAST DUE FOR MAR', -2900, 'Fees & Interest'],
    ['INTEREST CHARGE:PURCHASES', -3761, 'Fees & Interest'],
    ['OUTGOING WIRE TRANSFER FEE', -3000, 'Fees & Interest'],
    ['ATM WITHDRAWAL 004411 12/03 12 MAIN ST OAKLAND CA', -4000, 'Cash & ATM'],
    ['BKOFAMERICA ATM 12/03 #000123 DEPOSIT 12 MAIN ST OAKLAND CA', 24000, 'Cash & ATM'],
    ['Online Transfer to SAV ...4482 transaction#: 20771846302 05/03', -30000, 'Transfer'],
    ['Payment Thank You-Mobile', 84216, 'Transfer'],
    ['AUTOPAY PAYMENT RECEIVED - THANK YOU', 121033, 'Transfer'],
    ['INCOMING WIRE', 500000, 'Transfer'],
    ['Monthly Interest Paid', 1142, 'Income'],
    ['CASHBACK BONUS REDEMPTION', 2500, 'Income']
  ])('knows what %s is', (line, amount, is) => {
    expect(bankLine(line, amount)).toEqual({ category: is, categoryBy: 'rule' });
  });

  it.each(['CHECK 1042', 'CASHED CHECK # 1129', 'DEPOSIT', 'Counter Credit', 'MISC DEBIT', 'eDeposit in Branch/Store 05/24 10:14 AM 58 TIMBER WAY'])(
    'knows that nobody can tell what %s is', (line) => {
      expect(bankLine(line, 9000)).toEqual({});
    }
  );

  it.each([
    // A shop, a person or a purpose stands in them, or they could be two things.
    ['CHECK 1042 PAYEE OAK STREET DENTAL', -9000],
    ['CHECK INTO CASH 0042', -9000],
    ['DEPOSIT PHOTOS INC', -900],
    ['INTEREST PAYMENT', -9000],
    ['DIVIDEND COFFEE ROASTERS', 900],
    ['SERVICE CHARGE AUTO REPAIR', -9000],
    ['ANNUAL FEE CITY GYM', -9000],
    ['TRANSFER TO SAM SAMPLE', -9000],
    ['WITHDRAWAL FROM NETFLIX', -1599],
    ['AUTOMATIC PAYMENT', -9000],
    ['CREDIT KARMA', -900],
    ['LATE NIGHT TACOS', -900],
    ['ATM', -900],
    ['', -900]
  ])('leaves %s to the models', (line, amount) => {
    expect(bankLine(line, amount)).toBeNull();
  });
});
