import { expect, it } from 'vitest';
import { read, type Cell } from './pretendPage';

const CHECKS = ['2026-04-16 Check 1043 -900.00', '2026-04-21 Check 1044 -62.50', '2026-05-05 Check 1047 -148.00'];

it('reads checks below a title with a note, whose numbers stand behind their days, and a time without spaces', () => {
  expect(read([
    [[40, 'Harbor Savings Bank'], [330, 'Statement Period: Apr 12 2026-May 11 2026']], [[40, 'Your checking account, deposits and withdrawals']],
    [[40, 'Beginning Balance'], [-290, '2,000.00'], [330, 'Average Collected Balance'], [-570, '2,851.60']],
    [[40, 'Ending Balance'], [-290, '889.50'], [330, 'Days in Period'], [-570, '30']], 20,
    [[40, 'Checks Paid'], [120, 'No. Checks: 3'], [220, '*Indicates break in serial number or check processed on another day']],
    [[40, 'DATE'], [112, 'SERIAL NO.'], [-256, 'AMOUNT'], [316, 'DATE'], [392, 'SERIAL NO.'], [-536, 'AMOUNT']],
    [[40, '04/16'], [112, '1043'], [-256, '900.00'], [316, '05/05'], [392, '1047*'], [-536, '148.00']],
    [[40, '04/21'], [112, '1044'], [-256, '62.50']], [[466, 'Subtotal:'], [-576, '1,110.50']]
  ])).toEqual({ fits: true, lines: CHECKS });
});

it('reads checks with a star in front or a letter behind, below a summary that speaks of daily balances', () => {
  const paper = (...checks: Cell[][]) => read([
    [[40, 'Harbor Savings Bank'], [330, 'April 12, 2026 - May 11, 2026']], [[40, 'Your checking account, deposits and withdrawals']],
    [[40, '04/12'], [76, 'Beginning Balance'], [-290, '$2,000.00']], [[40, '3'], [76, 'Checks'], [-290, '$(1,110.50)'], [330, 'Average Daily Balance'], [-570, '$1,902.58']],
    [[40, '05/11'], [76, 'Ending Balance'], [-290, '$889.50']], 20, [[40, 'Checks'], [420, '3 checks totaling'], [-570, '$1,110.50']], ...checks
  ]);
  expect(paper(
    [[40, '* Indicates gap in check sequence'], [240, 'i = Electronic Image']],
    [[40, 'Number'], [100, 'Date Paid'], [-208, 'Amount'], [222, 'Number'], [274, 'Date Paid'], [-390, 'Amount']],
    [[40, '1043'], [59, 'i'], [100, '04/16'], [-208, '900.00'], [222, '1047*i'], [274, '05/05'], [-390, '148.00']],
    [[40, '1044'], [59, 'i'], [100, '04/21'], [-208, '62.50']]
  )).toEqual({ fits: true, lines: CHECKS });
  expect(paper(
    [[40, 'DATE'], [100, 'CHECK #'], [-208, 'AMOUNT($)'], [222, 'DATE'], [284, 'CHECK #'], [-390, 'AMOUNT($)']],
    [[40, '04/16'], [100, '1043'], [-208, '900.00'], [222, '05/05'], [284, '*1047'], [-390, '148.00']],
    [[40, '04/21'], [100, '1044'], [-208, '62.50']], [[40, '* indicates a skip in the numbers above this item'], [400, 'Total checks ='], [-570, '$1,110.50']]
  )).toEqual({ fits: true, lines: CHECKS });
});

it('reads the paper of a line printer: dots between the names, the amount in front of the words, names of balances over three rows', () => {
  expect(read([
    [[40, 'HARBOR FEDERAL SAVINGS BANK'], [330, 'STATEMENT PERIOD 12/11/26 - 01/12/27']], [[40, 'CLASSIC CHECKING, DEPOSITS AND WITHDRAWALS']], 10,
    [[73, 'BALANCE'], [212, 'TOTAL'], [499, 'BALANCE']], [[87, 'LAST'], [193, 'AMOUNT OF'], [514, 'THIS']], [[63, 'STATEMENT'], [183, 'DEBITS PAID'], [490, 'STATEMENT']],
    [[-106, '1,940.28'], [-236, '24.64'], [-533, '3,387.27']], 20,
    [[40, 'DEPOSITS AND OTHER CREDITS']], [[40, 'DATE......AMOUNT.TRANSACTION DESCRIPTION']],
    [[40, '12/15'], [-122, '1,471.63'], [128, 'ACH CREDIT 121526']], [[128, 'HALLOWAY MACHINE PAYROLL']], 20,
    [[40, 'OTHER DEBITS']], [[40, 'DATE......AMOUNT.TRANSACTION DESCRIPTION']],
    [[40, '12/14'], [-122, '3.00'], [128, 'DEBIT CARD PURCHASE 121126']], [[128, 'CITY METRO FARE']],
    [[40, '01/04'], [-122, '21.64'], [128, 'DEBIT CARD PURCHASE 010227']], [[128, 'BALANCE YOGA STUDIO']], 20,
    [[40, 'ACCOUNT BALANCE SUMMARY']], [[40, 'DATE......BALANCE'], [220, 'DATE......BALANCE']], [[40, '12/14'], [-122, '1,937.28'], [220, '12/15'], [-302, '3,408.91']]
  ])).toEqual({
    fits: true,
    lines: ['2026-12-14 DEBIT CARD PURCHASE 121126 CITY METRO FARE -3.00', '2026-12-15 ACH CREDIT 121526 HALLOWAY MACHINE PAYROLL 1471.63',
      '2027-01-04 DEBIT CARD PURCHASE 010227 BALANCE YOGA STUDIO -21.64']
  });
});

it('reads a card whose titles carry the sum of their part, and whose balance has the name of its month', () => {
  expect(read([
    [[40, 'Harbor Card Customer'], [420, 'Nov 1 \u2014 Nov 30, 2026']], [[40, 'Minimum Payment Due $25.00. Credit limit $6,500.00']],
    [[40, 'Previous Monthly Balance as of Oct 31, 2026'], [-570, '$864.30']], [[40, 'November Balance'], [-570, '$731.25']], 20,
    [[40, 'Date'], [90, 'Reference #'], [190, 'Description'], [-570, 'Amount']],
    [[40, 'Payments'], [-570, '-$200.00']], [[40, '11/05'], [90, 'F9273792BDML36B'], [190, 'AUTOMATIC PAYMENT - THANK YOU'], [-570, '-$200.00']], 8,
    [[40, 'Purchases and Other Debits'], [-570, '$66.95']],
    [[40, '11/10'], [90, 'P9279860KPQB10K'], [190, 'HOLLIS & REED ONLINE'], [-570, '$26.95']], [[190, 'Bath towel, 2 pack grey']],
    [[40, '11/12'], [90, 'P9272551RXHF25R'], [190, 'HOLLIS & REED GIFT CARD'], [-570, '$40.00']], [[190, 'Gift card $40.00']]
  ])).toEqual({
    fits: true,
    lines: ['2026-11-05 AUTOMATIC PAYMENT - THANK YOU 200.00', '2026-11-10 HOLLIS & REED ONLINE Bath towel, 2 pack grey -26.95', '2026-11-12 HOLLIS & REED GIFT CARD Gift card $40.00 -40.00']
  });
});
