import { describe, expect, it } from 'vitest';
import { offerIn } from './sentences.mjs';

/** Who a sentence is for, when it says it like this. */
const groupsOf = (who) => {
  const one = /(?:^(?:Anyone|Law)|personnel$|, you$)/.test(who) && !/, you$/.test(who);
  return offerIn(`${who} ${one ? 'gets' : 'get'} 10% off.`, '2027-01-01', [])?.groups ?? [];
};

describe('the people of a group under the names that sites give them', () => {
  it.each([
    ['students', ['College kids', 'PhD candidates', 'Student riders', 'Student drivers with good grades', 'Kids in high school', 'Anyone with a .edu address', 'People taking classes at a community college', 'If you are currently in school, you']],
    ['military', ['Our troops', 'Soldiers', 'Guard and Reserve members', 'Anyone who served in the armed forces', 'Anyone with a DD214', 'VA cardholders', 'ROTC cadets', 'Those currently serving in the military', 'If you\'re a vet, you']],
    ['teachers', ['Schoolteachers', 'Paraprofessionals', 'Child care providers', 'Librarians', 'School district employees', 'Homeschool parents', 'If you teach, you', 'Anyone with a school ID badge']],
    ['seniors', ['Older adults', 'Retirees', 'Golfers 55 and over', 'Guests 62+', 'Anyone sixty-five or older', 'Those born before 1962', 'Our older customers', 'If you\'re over 65, you', 'If you have turned 60, you']],
    ['responders', ['Cops', 'State troopers', 'Volunteer firefighters', '911 dispatchers', 'Police, fire and EMS', 'Park rangers', 'Search and rescue volunteers', 'If you wear a badge, you']],
    ['medical', ['RNs, LPNs and CNAs', 'Home health aides', 'Respiratory therapists', 'Hospital staff', 'Anyone who works in a hospital', 'Anyone with a hospital badge', 'If you work in healthcare, you']],
    ['assistance', ['SNAP recipients', 'Families who receive SNAP', 'WIC families', 'Residents of public housing', 'Households earning less than $40,000', 'Customers facing hardship', 'Customers who meet income guidelines', 'If you\'re on Medicaid, you']]
  ])('are %s: %j', (group, all) => {
    expect(all.filter((who) => !groupsOf(who).includes(group))).toEqual([]);
  });

  it.each([
    ['students', ['Interns', 'Former students', 'Our school team', 'New learners', 'Anyone with a good idea']],
    ['military', ['Military-grade tents', 'Anyone who served our food', 'Lamps in army green']],
    ['teachers', ['Coaches', 'Teaching tools', 'Employees of the month']],
    ['seniors', ['Senior managers', 'College seniors', 'Older phones', 'Orders over 65', 'Military retirees', 'Groups of 60 and up']],
    ['responders', ['Security guards', 'Fire pits', 'Police auctions']],
    ['medical', ['Nursing chairs', 'Hospital beds', 'Medical supplies']],
    ['assistance', ['Roadside assistance members', 'Snap buttons', 'Customers in need of a lamp']]
  ])('are no %s: %j', (group, all) => {
    expect(all.filter((who) => groupsOf(who).includes(group))).toEqual([]);
  });
});

describe('people who belong to somebody of a group', () => {
  it.each([
    ['Parents of students', ['students']], ['Spouses of nurses', ['medical']], ['Families of veterans', ['military']], ['Children of teachers', ['teachers']],
    ['Friends of seniors', ['seniors']], ['The families of our veterans', ['military']], ['Widows of first responders', ['responders']], ['Parents of students, teachers and nurses', ['students', 'teachers', 'medical']]
  ])('get it themselves, and not that group: %s', (who, groups) => {
    expect(groupsOf(who)).toEqual([]);
    // The same group alone gets it.
    expect(groupsOf(who.replace(/^.* of (?:our )?/, '').replace(/^./, (first) => first.toUpperCase()))).toEqual(groups);
  });

  it.each([
    ['Students and their parents', ['students']], ['Veterans and their families', ['military']], ['Military families', ['military']], ['Veterans and spouses of veterans', ['military']],
    ['Students, teachers and parents of students', ['students', 'teachers']], ['Members of the military and their families', ['military']]
  ])('leave it to the group when it gets it as well: %s', (who, groups) => {
    expect(groupsOf(who)).toEqual(groups);
  });
});
