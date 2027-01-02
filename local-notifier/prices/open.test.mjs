import { describe, expect, it } from 'vitest';
import { offerIn } from './sentences.mjs';

/** A price alone is not shown before something says that others pay more, so it does not count here. */
const groupsIn = (said) => {
  const { groups = [], plain = [] } = offerIn(said, '2027-01-01', ['lumora']) ?? {};
  return groups.filter((group) => !plain.some((one) => one.group === group && !one.isProven));
};

/** People write the same thing in countless ways. So where no usual way fits, what the sentence itself shows is enough. */
describe('a saving said in an unusual way', () => {
  it.each([
    ['Ten percent off? For nurses, always.', 'medical'],
    ['We know money is tight on a fixed income, so if you\'re 65 or better your first visit is $99 instead of $149.', 'seniors'],
    ['Members who have been approved for LIHEAP get an $18 credit on each monthly bill.', 'assistance'],
    ['Firefighters can have the $40 setup fee forgiven.', 'responders'],
    ['Students pay a $5 application fee instead of $30.', 'students'],
    ['The $85 adoption fee is reduced to $25 for veterans.', 'military'],
    ['Teachers, don\'t pay full price: 20% off is yours.', 'teachers'],
    ['Seniors ride for 75 cents; everyone else pays $2.', 'seniors'],
    ['Knock a fiver off any haircut with your student ID.', 'students']
  ])('is found: %s', (said, group) => {
    expect(groupsIn(said)).toContain(group);
  });

  it.each([
    // The group only does something, or is only spoken of.
    'Doctors recommend it, and you save 20%.', 'Students lose 50% off after graduation.', 'Students, they get 30% off.', 'Read how teachers use Lumora, now 20% off.', 'Students share a room and split the 20% off coupon.',
    // It is not so, or not now.
    'Students can\'t get 20% off.', 'Students got 50% off.', 'Students will be getting 50% off.', 'Student discount is not stackable with the 20% off sale.', 'You may have read online that we take 10% off for nurses.',
    // A thing with a name, and a sale for all.
    '20% off backpacks for students.', 'Gloves for nurses, 20% off.', 'Military and veterans: 15% off everything for everyone.', 'Students save big in our summer sale: 50% off.',
    // The saving comes from something else.
    'Students who pay for six months at a time save 10%.', 'Pay for the whole year by July 1 and students save 5%.', 'Teachers can deduct $300 from their taxes.', '20% off if your dog is a veteran.'
  ])('is not taken from: %s', (said) => {
    expect(groupsIn(said)).toEqual([]);
  });

  it('goes to the group that has it, and to no other in the sentence', () => {
    expect(groupsIn('Students pay full price, but seniors get 20% off.')).toEqual(['seniors']);
    expect(groupsIn('Teachers pay $10 and students enter free.')).not.toContain('teachers');
  });
});
