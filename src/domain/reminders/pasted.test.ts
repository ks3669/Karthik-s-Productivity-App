import { describe, expect, it } from 'vitest';
import { isSeveral, linesOf, tasksIn } from './pasted';

describe('pasted lines', () => {
  it('are several only when two of them say something', () => {
    expect(['Buy milk', ' Buy milk \n', '\n\nBuy milk', '', '\n\n'].map(isSeveral)).toEqual([false, false, false, false, false]);
    expect(['Buy milk\nBread', 'Buy milk\r\nBread', 'Buy milk\rBread', 'a\n\n\n  b'].map(isSeveral)).toEqual([true, true, true, true]);
  });

  it('lose the sign of a list, and nothing else', () => {
    expect(linesOf('- Buy milk\n* Bread\n• Jam\n3. Honey\n12) Tea\n[ ] Rice\n- [x] Salt\n☐ Oil\n— Eggs')).toEqual(
      ['Buy milk', 'Bread', 'Jam', 'Honey', 'Tea', 'Rice', 'Salt', 'Oil', 'Eggs']
    );
    expect(linesOf('3.5 kg flour\n-5 degrees outside\n2 eggs\n1/2 cup sugar')).toEqual(
      ['3.5 kg flour', '-5 degrees outside', '2 eggs', '1/2 cup sugar']
    );
    expect(linesOf('One\n\n---\n***\n  \nTwo   words')).toEqual(['One', 'Two words']);
  });

  it('are no reminders when one of them is as long as a page', () => {
    expect(tasksIn('Buy milk\nBread')).toEqual(['Buy milk', 'Bread']);
    expect(tasksIn('Buy milk')).toEqual([]);
    expect(tasksIn(`Buy milk\n${'word '.repeat(120)}`)).toEqual([]);
  });

  it('are read quickly, also when there are 5,000', () => {
    const many = Array.from({ length: 5000 }, (_, index) => `- [ ] Task number ${index} with some words behind it`).join('\n');
    const from = performance.now();
    expect(tasksIn(many)).toHaveLength(5000);
    expect(isSeveral(many)).toBe(true);
    expect(isSeveral(' '.repeat(50_000))).toBe(false);
    expect(performance.now() - from).toBeLessThan(500);
  });
});
