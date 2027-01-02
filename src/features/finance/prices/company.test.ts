import { expect, it } from 'vitest';
import type { Transaction } from '../../../domain/finance/types';
import { companyOf } from './company';

const line = (description: string, more: Partial<Transaction> = {}): Transaction =>
  ({ id: description, accountId: 'a', importId: 'i', date: '2026-12-12', description, amount: -1299, ...more });

it('names the one company that the lines are about', () => {
  expect(companyOf([line('TUNEHAVEN.COM CA')])).toBe('Tunehaven');
  expect(companyOf([line('TUNEHAVEN 8005551234 CA'), line('TUNEHAVEN', { company: 'Tunehaven', companyBy: 'model' })])).toBe('Tunehaven');
  // One of them came back. Something was paid all the same.
  expect(companyOf([line('TUNEHAVEN', { amount: 1299 }), line('TUNEHAVEN')])).toBe('Tunehaven');
});

it('names nothing for several companies, and for no line', () => {
  expect(companyOf([])).toBeNull();
  expect(companyOf([line('TUNEHAVEN'), line('LINGOPATH')])).toBeNull();
});

it('never names a person, also when somebody has written a name on the line', () => {
  for (const description of ['Zelle payment to Katherine Walker 1TE0XYZ', 'VENMO *KATHERINE WALKER', 'ONLINE TRANSFER TO KATHERINE WALKER']) {
    expect(companyOf([line(description)]), description).toBeNull();
    expect(companyOf([line(description, { company: 'Katherine Walker', companyBy: 'you' })]), description).toBeNull();
  }
});

it('never names the bank, nor a line that names nobody', () => {
  for (const description of ['MONTHLY SERVICE FEE', 'Online Transfer to SAV ...4821 transaction#: 10000001215', 'CHECK 1043', 'DEPOSIT', '****1234'])
    expect(companyOf([line(description)]), description).toBeNull();
  expect(companyOf([line('MONTHLY SERVICE FEE', { company: 'Northfield Bank', companyBy: 'you' })])).toBeNull();
});

it('names nobody who only paid, like an employer', () => {
  expect(companyOf([line('BRIGHTWATER LOGISTICS PAYROLL', { amount: 214836 })])).toBeNull();
});

it('names nothing that the server would refuse', () => {
  expect(companyOf([line('ACME UTIL', { company: 'Acme 12345678', companyBy: 'you' })])).toBeNull();
  expect(companyOf([line('ACME UTIL', { company: 'pat@acme.example', companyBy: 'you' })])).toBeNull();
});
