import { jsPDF, type jsPDFOptions } from 'jspdf';
import type { Cents, Day } from '../../domain/finance/types';

/** For the tests: made-up statements as PDFs, drawn the way banks draw theirs. The people, the banks and the numbers do not exist. */

/** A payment of a made-up statement: day, words, and more words in the rows below. Below zero is money out. */
export interface Made {
  day: Day;
  words: string[];
  amount: Cents;
}

export const made = (day: Day, words: string | string[], dollars: number): Made => ({ day, words: [words].flat(), amount: Math.round(dollars * 100) });

/** '1,234.50' */
export const plain = (cents: Cents): string => (Math.abs(cents) / 100).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ',');
export const minus = (cents: Cents): string => (cents < 0 ? '-' : '') + plain(cents);
export const sum = (lines: readonly Made[]): Cents => lines.reduce((all, { amount }) => all + amount, 0);
/** '10/03' */
export const short = (day: Day): string => `${day.slice(5, 7)}/${day.slice(8)}`;
/** '10/03/26' */
export const withYear = (day: Day): string => `${short(day)}/${day.slice(2, 4)}`;
/** 'Oct 3' */
export const named = (day: Day): string => new Date(`${day}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

const TOP = 60;
const BOTTOM = 720;

/** A sheet of paper that is written from the top to the bottom. Numbers end at their place, words begin there. */
export class Paper {
  readonly pdf: jsPDF;
  y = TOP;
  page = 1;
  /** Drawn on every new page, like the name of the bank and the names of the columns. */
  head: () => void = () => {};
  foot: () => void = () => {};

  constructor(options: jsPDFOptions = {}) {
    this.pdf = new jsPDF({ unit: 'pt', format: 'letter', ...options });
    this.pdf.setFontSize(9);
  }

  at(x: number, text: string): this {
    this.pdf.text(text, x, this.y);
    return this;
  }

  end(x: number, text: string): this {
    this.pdf.text(text, x, this.y, { align: 'right' });
    return this;
  }

  down(by = 11): this {
    this.y += by;
    return this;
  }

  /** Begins a new page when fewer points than these are left. */
  room(points: number): this {
    if (this.y + points > BOTTOM) this.next();
    return this;
  }

  next(): this {
    this.foot();
    this.pdf.addPage();
    this.page += 1;
    this.y = TOP;
    this.head();
    return this;
  }

  bytes(): Uint8Array {
    this.foot();
    return new Uint8Array(this.pdf.output('arraybuffer'));
  }
}
