import { describe, expect, it } from 'vitest';
import { immigrationLine } from './offices';

const OUT = -41000;
const immigration = (company: string) => ({ company, companyBy: 'rule', category: 'Immigration', categoryBy: 'rule' });

describe('money to an office for immigration', () => {
  it.each([
    ['USCIS', ['USCIS PHOENIX LOCKBOX', 'USCIS WFC', 'USCIS I-765, 800-375-5283 DC20579 US', 'USCIS N400 PAYM', 'DHS USCIS', 'PAYPAL *USCIS', 'USCIS.GOV PAYMENT', 'Uscis Premium Processing',
      'USCIS8003755283 DC', 'USCIS LAWRENCE MA', 'CHECK 1043 USCIS', 'US CITIZENSHIP & IMMIGRATION SVCS', 'U.S. CITIZENSHIP AND IMM']],
    ['USCIS', ['DEBIT PURCHASE -VISA PAY.GOV USCISGARLAND TX', 'DEBIT PURCHASE -VISA US CITIZENSHIP AND IMMWASHINGTON DC', 'USCIS BIOMETRIC SERVICE FEE']],
    ['US Department of Homeland Security', ['U.S. Dept of Homeland Security', 'US DEPARTMENT OF HOMELAND SE', 'US HOMELAND SECURITY DES:PAYMENT']],
    ['SEVIS I-901', ['US STUDENT & EV I901 FEE 800-375-5283 VT', 'SEVIS WICHITA FALLS TX', 'I-901 SEVIS FEE', 'I-901 FEE', 'FMJFEE.COM', 'SEVISI-901#680525 EUGENE OR']],
    ['ESTA', ['USCUSTOMS ESTA APPL PMT INDIANAPOLIS US', 'CBP ESTA', 'ESTA APPL FEE']],
    ['EVUS', ['USCUSTOMS EVUS', 'CBP EVUS']],
    ['I-94', ['USCUSTOMS I94', 'CBP I-94']],
    ['National Visa Center', ['NVC AOS FEE', 'NVC IV FEE', 'NVC IMMIGRANT VISA FEE']],
    ['US Department of State', ['USTRAVELDOCS.COM', 'MRV FEE']],
    ['US Immigration Court', ['US DOJ EOIR', 'US IMMIGRATION COURT FAYETTEVILLE NC', 'Immigration Court Wichita KS']],
    ['IRCC', ['CIC ONLINE/CIC EN LIGNE', 'IRCC OTTAWA', 'CITIZENSHIP AND IMMIGRATION CANADA']],
    ['UK Visas and Immigration', ['UKVI 3AC7991B-235D-499 LONDON GB', 'UKVI3JG0061591675', '2XAA100177502 UKVI UKVI UNITED KINGDOM', 'IMMIGRATION HEALTH SURCHARGE']],
    ['Australian Home Affairs', ['Home Affairs Online SOUTHPORT AU', 'DEPT OF HOME AFFAIRS']],
    ['Immigration New Zealand', ['NZETA', 'IMMIGRATION NEW ZEALAND', 'IMMIGRATION NZ']],
    ['VFS Global', ['VFS GLOBAL NEW YORK', 'VFSGLOBAL.COM', 'VFS Services USA Inc.', 'DEBIT PURCHASE -VISA VFS GLOBALCHICAGO IL']],
    ['TLScontact', ['TLSCONTACT', 'TLS CONTACT']],
    ['BLS International', ['BLS INTERNATIONAL SERVICES', 'BLS INTL']],
    ['CKGS', ['CKGS', 'COX & KINGS GLOBAL SERVICES']],
    ['CGI Federal', ['CGI FEDERAL']]
  ])('is known for %s', (company, lines) => {
    for (const line of lines) expect(immigrationLine(line, OUT), line).toEqual(immigration(company));
  });

  it('is looked for only where a line can be read to the end in a moment', () => {
    expect(immigrationLine(`${'X '.repeat(200)}USCIS`, OUT)).toBeNull();
    const before = performance.now();
    immigrationLine(`${'INTERNATIONAL CITIZENSHIP NVC '.repeat(20_000)}FEE`, OUT);
    expect(performance.now() - before).toBeLessThan(200);
  });
});

describe('what only looks like it', () => {
  it.each([
    ['the card', ['VISA PURCHASE', 'BK OF AMER VISA ONLINE PMT', 'VISA DIRECT', 'VISA PROVISIONING SERVICE', 'Visa (Authorization Hold)', 'Passport Visa', 'CHASE VISA', 'VISA CHECK CARD', 'VISA MONEY TRANSFER', 'VANILLA VISA']],
    ['a passport', ['US DEPT OF STATE', 'US DEPARTMENT OF STATE PASSPORT FEE', 'PASSPORT SERVICES', 'HM PASSPORT OFFICE DURHAM GB', 'GRO HM PASSPORT OF', 'NEW ROCHELLE PASSPORT NY']],
    ['a fast lane at the airport', ['USCUSTOMS TRUSTEDTRAVELER', 'DHS TTP GLOBAL ENTRY', 'US DEPT OF HOMELAND SECURITY TRUSTED TRAVELER', 'US DEPT OF HOMELAND SECURITY TSA PRECHECK', 'IDEMIA', 'IDENTOGO', 'TELOS', 'CLEAR']],
    ['customs duty', ['U.S. Customs and Border Protection', 'US CUSTOMS DUTY', 'CBP']],
    ['a lawyer, an agency, a doctor or a translator', ['FRAGOMEN DEL REY', 'BOUNDLESS IMMIGRATION', 'BEACON IMMIGRATION', 'IMMIGRATION LAW CENTER', 'CITIZENSHIP AND IMMIGRATION LAW GROUP', 'US IMMIGRATION ATTORNEYS LLC', 'CITIZENPATH',
      'WORLD EDUCATION SERVICES', 'RUSHMYPASSPORT', 'CIBTVISAS', 'VISAHQ', 'IVISA', 'USCIS MEDICAL EXAM', 'USCIS CERTIFIED TRANSLATIONS', 'USCIS PHOTOS']],
    ['the same letters', ['DHS FOOD STAMPS', 'OREGON DHS', 'ICE HOUSE', 'DOS TOROS', 'NY DOS CORPORATIONS', 'EMBASSY SUITES', 'CONSULATE HEALTH CARE', 'HOMELAND STORES 112', 'HOMELAND SECURITY ALARMS LLC', 'HOMELAND SECURITY SYSTEMS',
      'I-94 TRUCK STOP', 'I-485 EXPRESS LANES NC', 'UNIT I 901 STORAGE', 'RESTAURANT', 'LA FIESTA', 'RIVER RIDGE ESTA', 'ESTA', 'US IMMIGRATION C', 'OAK HILL ESTATES', 'HEINZ', 'CIC BANK', 'PROGRESSIVE INS', 'VFS US LLC', 'BLS FARMS', 'TLS MOTORS',
      'NVC TECHNOLOGIES', 'EVUSHELD INFUSION CENTER', 'HOME AFFAIRS FURNITURE', 'HOME OFFICE SUPPLY', 'CUSTOMS HOUSE BREWERY', 'THE LOCKBOX STORAGE']],
    ['money to a person for it', ['Zelle payment to MARIA SAMPLE for "uscis fee"; Conf# 12ab', 'VENMO PAYMENT USCIS FEE']],
    ['the fee of the bank for paying it', ['FOREIGN TRANSACTION FEE UKVI LONDON', 'INTL TRANSACTION FEE IRCC', 'INTERNATIONAL SERVICE FEE VFS GLOBAL', 'CASH ADVANCE FEE USCIS', 'INTEREST CHARGE ON PURCHASES USCIS', 'NSF FEE USCIS LOCKBOX']],
    ['nothing', ['', '   ', '...']]
  ])('is not %s', (_, lines) => {
    for (const line of lines) expect(immigrationLine(line, OUT), line).toBeNull();
  });
});

describe('money from such an office', () => {
  it.each(['USCIS REFUND', 'USCIS ELIS 8003755283 DC', 'UKVI LONDON GB', 'VFS GLOBAL REFUND', 'U.S. Dept of Homeland Security REFUND', 'POINT OF SALE DEPOSIT VFS GLOBAL'])(
    'is a fee that came back: %s', (line) => {
      expect(immigrationLine(line, 41000)).toMatchObject({ category: 'Immigration' });
    }
  );

  it.each(['USCIS PAYROLL', 'DHS USCIS SALARY DIR DEP', 'ELECTRONIC DEPOSIT USCIS', 'US DEPT OF HOMELAND SECURITY', 'VFS GLOBAL', 'CGI FEDERAL INC PAYMENT', 'EOIR FED SAL'])(
    'can be pay: %s', (line) => {
      expect(immigrationLine(line, 215000)).toBeNull();
    }
  );
});
