import { describe, expect, it } from 'vitest';
import { offerIn, rowsIn, sentencesIn, shapeOf, termsFor, termsIn } from './sentences.mjs';

describe('a sentence that gives a group a lower price', () => {
  it.each([
    // The price first, then for whom.
    ['85% off, just for students', ['students']],
    ['Free Pennywise for college students', ['students']],
    ['Free for eligible students and teachers.', ['students', 'teachers']],
    ['Get 40% off an annual subscription for students and educators.', ['students', 'teachers']],
    ['No monthly fee for students under 24.', ['students']],
    ['Get half price membership if you are a student.', ['students']],
    ['Get access for [$9.99 USD, €8.99, £7.99] a year while you’re a verified college or university student.', ['students']],
    ['50% Off (Verified Students)', ['students']],
    ['We offer a 50% discount to students and other members of academia.', ['students']],
    // For whom first, then the price.
    ['Students and teachers save 71%.', ['students', 'teachers']],
    ['If you’re a teacher, military member, or medical professional, you get 25% off a yearly plan.', ['teachers', 'military', 'medical']],
    ['Active duty military, veterans, and their families receive 10% off.', ['military']],
    ['Eligible military, medical professionals, teachers, and more may get up to $600 off a bike.', ['military', 'medical', 'teachers']],
    ['Students with a valid .edu email get 6 months free.', ['students']],
    ['The $12 monthly fee is waived for students ages 17 to 23.', ['students']],
    ['Seniors 65+ ride free.', ['seniors']],
    ['Members 65 and older save 10%.', ['seniors']],
    ['Senior citizens (age 62+) receive a 10% discount.', ['seniors']],
    ['SNAP and Medicaid recipients get the plan for $6.99/month.', ['assistance']],
    ['EBT cardholders pay $6.99 a month.', ['assistance']],
    ['Nurses and other healthcare workers save 20% on shoes.', ['medical']],
    ['First responders get 25% off accessories', ['responders']],
    ['We offer all college students a free year.', ['students']],
    // As a thing with a name.
    ['Try Tunehaven Premium Student free for 1 month, just $5.99/month after that.', ['students']],
    ['Price includes 10% monthly Student discount applied to base monthly rate.', ['students']],
    ['Student plan: $4.99/month', ['students']],
    ['Military discount – 15% off', ['military']],
    ['Get 4 lines for $25/month per line on a Basic plan with Military Savings.', ['military']],
    ['Adults $20, students $15, seniors $12.', ['students', 'seniors']],
    ['Show your student ID and get 10% off.', ['students']],
    ['Are you a student? Get 50% off Premium.', ['students']],
    ['Welcome teachers and students! Enjoy this exclusive discount of 40% off.', ['teachers', 'students']],
    ['Plans start at $30 a month per line with Basic Saver w/55+ Savings.', ['seniors']],
    ['SNAP Explorer card holders can get $5 admission for up to ten guests.', ['assistance']],
    ['Seniors 65 and older ride for half fare with a valid ID.', ['seniors']],
    ['Military (with ID): $18', ['military']],
    ['Show your EBT card and pay only $5 per person.', ['assistance']],
    ['Subscribe as a student for just $1 a week.', ['students']],
    ['College students: unlimited digital access for $1/week', ['students']],
    ['Get 40% off as a verified student.', ['students']],
    ['If you receive SNAP or Medicaid, you can get Fernwood Plus for half price.', ['assistance']],
    ['Members of the military get 10% off year round.', ['military']],
    ['Nurses, get 3 months of Bramble Premium free!', ['medical']],
    ['Senior citizens (62 and up) get in free on Wednesdays.', ['seniors']],
    ['Bramble Student is just $4.99 a month for up to four years.', ['students']],
    ['For students, a year of Bramble costs just $19.', ['students']],
    ['Seniors save big: $12 off every ticket.', ['seniors']],
    ['Student monthly pass $28', ['students']],
    ['Digital subscription for educators – $5/month', ['teachers']],
    // A lower price without a number.
    ['We offer discounts to students, seniors and first responders.', ['students', 'seniors', 'responders']],
    ['We offer exclusive discounts for active‑duty military, veterans and their families.', ['military']],
    ['Military discount available to active, former and retired military members.', ['military']],
    ['Special pricing is yours as long as you are a student, healthcare worker, first responder or senior.', ['students', 'medical', 'responders', 'seniors']]
  ])('is found: %s', (sentence, groups) => {
    expect(offerIn(sentence)?.groups.toSorted()).toEqual(groups.toSorted());
  });

  it('gives the words of the page as they are', () => {
    expect(offerIn('• Students’ friends pay, but students save 20% – always.')).toMatchObject({ said: 'Students’ friends pay, but students save 20% – always.' });
  });

  it('likes a sentence with the price in it better than one without', () => {
    const score = (sentence) => offerIn(sentence).score;
    expect(score('Students get 20% off every plan.')).toBeGreaterThan(score('We offer special discounts for students.'));
    expect(score('Students get 20% off every plan.')).toBeGreaterThan(score('Free access for students.'));
  });
});

describe('a sentence that gives a group nothing', () => {
  it.each([
    // The price is for everybody, and the group only stands near it.
    'Join 10 million students and get 20% off your first order.',
    'Loved by students – free forever.',
    'Used by students in 40 countries, from $10 a month.',
    'Students love our free app.',
    'Get the plan that seniors love for $30 a month.',
    'Save 20% when you buy two, a hit with teachers.',
    'New customers get 50% off and students can ask in store.',
    'Free delivery on orders over $35, and a magazine for teachers.',
    '95% of students say they get better grades for $10 a month.',
    'And 16% of those members are international students.',
    // Everybody is meant, or families are.
    'Plans for individuals, families and students start at $5.99/month.',
    'Free for individuals, students and teachers.',
    'Families save 20%.',
    'Everyone saves 20% with a family plan.',
    'Students, professionals and families save with a second line for $20 a month.',
    'Receive credit of $1200, $900 or $500 for customers on an Unlimited Plus plan.',
    // A thing is called after them, or it is not about its price for them.
    'Save 20% on student backpacks.',
    '20% off backpacks for students.',
    'Military-grade encryption for $2.99 a month.',
    'Military jackets 20% off.',
    'The military watch costs $99.',
    'Senior managers get a free trial.',
    'Save $30 on a case for teachers’ tablets.',
    'Senior dog food 20% off.',
    'Meet a senior trainer for $20.',
    'Veterans Day sale: 20% off everything.',
    'Free lesson plans for teachers.',
    'Yoga teacher training: $500 off.',
    'Talk to a nurse for free 24/7.',
    'Student loans from $5,000 with no fees.',
    'Free or reduced-priced lunch through the National School Lunch Program, Senior Citizen rent increase exemption, Disability rent increase exemption and a benefit from a utility.',
    'We were able to snap a picture for $5 with the cardholders.',
    // New customers of a school are called students too.
    'New students: 2 weeks for $40.',
    'New students get 30 days for $49.',
    'Groups of 10 or more students: $9 each, book ahead.',
    // Money that goes to them, or comes from them.
    'We donate 5% of proceeds to veterans.',
    'Win a $5,000 scholarship for students.',
    'Hire a teacher from $15 per hour.',
    'Our teachers earn up to $40 an hour.',
    'We help students save $500 on textbooks.',
    // It is not so, or it is only asked.
    'We do not offer student discounts.',
    'Student discount is not available on annual plans.',
    'Discounts do not apply to students, military or seniors.',
    'Students under 12 are not allowed, $5 fee.',
    'Do students get 50% off?',
    'How do I get the military discount?',
    'What discounts are available for students?',
    'We no longer offer discounts to teachers.',
    'We can’t offer discounts to students right now.',
    'We used to offer discounts to students.',
    'We are unable to offer a student discount.',
    'We stopped offering discounts to seniors.',
    'Discounts for students coming soon.',
    'We may offer discounts to students in the future.',
    'Neither students nor seniors get a discount.',
    'Do you have a student discount?',
    'If your student status isn’t verified, we enroll you at 40% off the regular price.',
    // A fee, a fine or what something costs them elsewhere.
    'Dance students pay a $35 costume fee.',
    'Seniors pay a $5 parking fee.',
    'Students who return books late pay $1 a day.',
    'The average student pays $1,200 a year for books.',
    'Students get 1 credit, and the exam is $95.',
    'Students under 18 need a parent, and parking is $10.',
    'Medicaid plans with a $0 premium.',
    // Told of them, or for other people.
    'Our yoga students save $20 when they bring a friend.',
    'Read how teachers use Bramble, now 20% off.',
    'Power for schools, students and teachers at no extra cost.',
    'College seniors receive a free cap and gown.',
    // It says nothing, or not what.
    'Learn more about our student discount.',
    'Student discount',
    'Student discount applies to orders over $50.',
    'Students learn with ad-free music.',
    'As a student, I saved 50%.',
    'Everything a student needs, from $5.',
    'Students save {{discount}} or 20% today.'
  ])('is left out: %s', (sentence) => {
    expect(offerIn(sentence)).toBeNull();
  });

  it('leaves out what is too long to show, and does not cut it', () => {
    expect(offerIn(`Students save 20% on ${'every single plan and '.repeat(15)}more.`)).toBeNull();
  });
});

describe('the sentences of a piece of text', () => {
  it('does not end one at a price, a short word or a small letter', () => {
    expect(sentencesIn('Students pay $6.99 vs. $12.99 in the U.S. Army store. Cancel anytime.')).toEqual(['Students pay $6.99 vs. $12.99 in the U.S. Army store.', 'Cancel anytime.']);
  });

  it('goes on over a line break only when the next line plainly belongs to it', () => {
    expect(sentencesIn('85% off,\njust for students')).toEqual(['85% off, just for students']);
    expect(sentencesIn('Students: 10% off\nSeniors: 15% off')).toEqual(['Students: 10% off', 'Seniors: 15% off']);
  });

  it('gives a question together with its answer as well', () => {
    expect(sentencesIn('Are you a student? Get 50% off.')).toEqual(['Are you a student?', 'Are you a student? Get 50% off.', 'Get 50% off.']);
  });

  it('joins a group and its price in a list only when a colon leads from one to the other', () => {
    expect(rowsIn(['Adults (16-64):', '$27', 'Seniors (Ages 65+):', '$24', 'Veterans:', 'Free'])).toEqual(['Seniors (Ages 65+): $24', 'Veterans: Free']);
    expect(offerIn('Seniors (Ages 65+): $24').groups).toEqual(['seniors']);
    // A table with its names in the first row, and a label for something else.
    expect(rowsIn(['Adults', 'Seniors', '$27', '$24', 'Questions from seniors:', '$5', 'Seniors:', 'Lunch for $5'])).toEqual([]);
  });
});

describe('who may have an offer', () => {
  const offer = { groups: ['students'], said: 'Students save 20%.' };

  it('is told by the page’s own sentence, the plainest one', () => {
    expect(termsFor(termsIn(['Students must verify once a year.', 'Offer available only to students at an accredited college.', 'Cancel anytime.']), offer))
      .toBe('Offer available only to students at an accredited college.');
  });

  it('is left away when the page does not say it, asks it, or says it about others', () => {
    expect(termsFor(termsIn(['Terms apply to every order that is made.', 'Is the offer only available to students here?', 'Teachers must show a valid school ID at the desk.', 'Only for students, and only $5 for the first month.']), offer)).toBeUndefined();
  });
});

it('turns a sentence into its shape', () => {
  expect(shapeOf('Students and teachers save 71%.')).toEqual({ shape: 'G and G C.', groups: ['students', 'teachers'] });
  expect(shapeOf('New students pay $40, families $60.').shape).toBe('new X pay P, O P.');
});

describe('wording that is careful, or asks first', () => {
  it.each([
    // The offer is still the one of the page, and what takes it back is not.
    ['Seniors 65 and older may save up to 15% on car insurance.', 'seniors', 'Seniors 65 and older may no longer save 15% on car insurance.'],
    ['Our 20% discount is available to veterans.', 'military', 'Our 20% discount is not available to veterans.'],
    ['Teachers could get up to 30% off.', 'teachers', 'Teachers could get up to 30% off if we had the money.'],
    ['Are you a student? Yes, we take 20% off for you.', 'students', 'Are you a student? No, we take nothing off for you.'],
    // A fee that is taken away is a lower price, and one that the group has to pay is none.
    ['We waive the $35 activation fee for first responders.', 'responders', 'We charge a $35 activation fee for first responders.'],
    ['Veterans never pay the $12 monthly service fee.', 'military', 'Veterans pay the $12 monthly service fee.'],
    ['Nurses skip the enrollment fee.', 'medical', 'Nurses pay the enrollment fee.'],
    ['No monthly fee and no minimum balance for students ages 15 to 24.', 'students', 'No discounts and no free checks for students ages 15 to 24.'],
    // How many of them there are says nothing about who they are, and a visit that they book is no price of theirs.
    ['Teachers and their families save 5%.', 'teachers', 'Families of teachers save 5%.'],
    ['Students enrolled in two or more classes save 5%.', 'students', 'Families with two or more students enrolled save 5%.'],
    ['Teachers can visit the museum free.', 'teachers', 'Teachers can book a visit at no cost.'],
    ['Active-duty U.S. military may check two bags free.', 'military', 'Students can check out books free of charge.'],
    ['Free dessert if your guest is 62 or older.', 'seniors', 'Free dessert if the chef is 62 or older.'],
    ['Tickets for doctors and nurses, 20% off.', 'medical', 'Gloves and masks for doctors and nurses, 20% off.'],
    // A club for everybody takes nothing from the group beside it.
    ['10% discount on nightly rates for AAA members, military and seniors over 62.', 'military', '10% discount on nightly rates for all members, military and seniors.'],
    ['Get exclusive military pricing when you verify.', 'military', 'Get exclusive military news when you verify.'],
    ['Sign up with your school email to get 60% off.', 'students', 'Sign up with your email to get 60% off.'],
    ['Teachers, don’t pay full price: 20% off is yours.', 'teachers', 'Teachers don’t get 20% off.'],
    // Help with money, asked for or shown.
    ['If your income is low, you can pay a reduced fee for your visit.', 'assistance', 'If your bag is small, you can pay a reduced fee for your visit.'],
    ['Customers with a low income may qualify for Connect Assist at $14.95 a month.', 'assistance', 'Customers with a low bill may qualify for Connect Assist at $14.95 a month.'],
    ['Members with household income at or below 60% of the state median receive 25% off.', 'assistance', 'Members with 60% of the votes receive 25% off.'],
    ['If you receive SNAP, your ticket is $3.', 'assistance', 'If you receive a ticket, it is $3.'],
    ['Does your family use WIC? You get in for $2 with the card.', 'assistance', 'Does your family use soap? You get in for $2 with the card.']
  ])('is an offer: %s (%s), and this is none: %s', (said, group, none) => {
    const groupsIn = (text) => {
      const { groups = [], plain = [] } = offerIn(text, '2027-01-01', []) ?? {};
      return groups.filter((one) => !plain.some((price) => price.group === one && !price.isProven));
    };
    expect(groupsIn(said)).toContain(group);
    expect(groupsIn(none)).toEqual([]);
  });
});
