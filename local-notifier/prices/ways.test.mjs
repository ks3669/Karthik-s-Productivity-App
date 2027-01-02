import { describe, expect, it } from 'vitest';
import { saidOn, shows } from './madeUp/lumora.mjs';

/**
 * Ways to say a true offer that the reader once passed over. Each stands beside a twin of nearly the same words that
 * is none, because a way in must not let the wrong ones in with it.
 */
const PAIRS = {
  'the things that are sold, in words that no list can hold': [
    ['Our artisan sourdough and pastries are 10% off for students.', 'Our rumormonger insists pastries are 10% off for students.'],
    ['Snorkel rentals and kayak tours are 20% off for students.', 'Pranksters and bloggers insist kayak tours are 20% off for students.'],
    ['Haircuts, perms and blowouts are $5 off for seniors on Tuesdays.', 'Haircuts, perms and blowouts were $5 off for seniors on Tuesdays.'],
    ['Firehouse, precinct or ambulance, first responders get 20% off.', 'Firehouse, precinct or ambulance, he joked, first responders get 20% off.'],
    ['From pencils to projectors, teachers save 20% at Lumora.', 'From what bloggers scribbled, teachers save 20% at Lumora.'],
    ['Lumora’s algorithmic tutor is half price for students.', 'Rivalo’s algorithmic tutor is half price for students.'],
    ['The neighborhood tickets are 20% off for students.', 'The neighbors whisper tickets are 20% off for students.'],
    ['All scooters and unicycles are 15% off for students.', 'All scooters vanished, unicycles are 15% off for students.'],
    ['Smoked brisket, ribs and sausages are 10% off for veterans.', 'Smoked brisket, ribs and sausages are never 10% off for veterans.']
  ],
  'a short lead before a colon': [
    ['Bingo, brunch and bargains: seniors save 10% every Wednesday.', 'Gossip, hearsay and bargains: seniors save 10% every Wednesday.'],
    ['Stretch your ramen money: get 25% off with a student ID.', 'Satirical ramen headline: get 25% off with a student ID.'],
    ['Silver whiskers discount: 10% off for guests 60 and up.', 'Hypothetical brochure text: 10% off for guests 60 and up.'],
    ['Long shifts deserve comfy clogs: nurses get 25% off.', 'Nurses deserve 25% off comfy clogs.'],
    ['Groceries delivered, simplified: SNAP members save 20%.', 'Groceries competitor leaflet: SNAP members save 20%.'],
    ['Crossword and puzzle club: students get 20% off.', 'Crossword clue: students get 20% off.'],
    ['Dear friends: students get 20% off.', 'Dear diary: students get 20% off.'],
    ['Scribble, sketch, doodle: students get 20% off.', 'Scribbled quiz question: students get 20% off.']
  ],
  'a reason': [
    ['Students receive 15% off because we love supporting education.', 'Students save $15 a week because they share a room.'],
    ['Students get 50% off because education matters.', 'Students save 50% because our new plans are shorter.'],
    ['Because you give so much, teachers get 30% off.', 'Because it was a slow week, teachers get 30% off.'],
    ['To say thank you for your service, we offer a 10% military discount every day.', 'To say it plainly, we offer a 10% military discount every day.'],
    ['We believe learning should never be held back by price, which is why students get Lumora for half price.', 'We believe students should get Lumora for half price.'],
    ['We think school costs enough. That is why students get 50% off.', 'We think students would get 50% off.']
  ],
  'groups in other words': [
    ['Military & Veterans | 15% off', 'Military & Veterans | 15% off everything for everyone'],
    ['Active & retired military: $10 off any service', 'Active & retired members: $10 off any service, military or not'],
    ['Active and retired police officers get 10% off.', 'Retired: police officers get 10% off.'],
    ['Teachers & school staff get 10% off with ID', 'Teachers & school staff get 10% of the seats'],
    ['Students and recent grads save 30% sitewide.', 'Recent grads save 30% sitewide.'],
    ['60 & over: 10% off every Tuesday', '40 & over: 10% off every Tuesday'],
    ['60 & over: 10% off every Tuesday', '60 & over pieces: 10% off every Tuesday'],
    ['60 and over: 15% discount every day', '60 and over: 15% discount per case'],
    ['Active or retired military: $10 off any service', 'Active or retired military: $10 off any service for everyone'],
    ['RNs save 20% on every order.', 'RNs save 20% of lives in an emergency.'],
    ['RNs, LPNs and CNAs save 20%.', 'Turns, kilns and cnas save 20%.'],
    ['Got a .edu email? Get 50% off Lumora Premium.', 'Got an email? Get 50% off Lumora Premium.'],
    ['Sign up with your .edu email and get 50% off.', 'Sign up with your email and get 50% off.'],
    ['Sign up with your .edu email and get 50% off.', 'University employees get 50% off with a .edu email.']
  ],
  'a word to the reader': [
    ['Students, you get 30% off.', 'Students, they get 30% off.'],
    ['Students, you get 30% off at Lumora.', 'Students, ask your parents: they get 30% off at Lumora.'],
    ['You’re a teacher? Get 30% off your lunch.', 'You’re a teacher? Then you know 30% of kids get free lunch.'],
    ['You’re a student? You save 30%!', 'You’re a student? They save 30%!'],
    ['Calling all students: unlock 20% off everything at Lumora.', 'Calling all students: everyone gets 20% off everything at Lumora.'],
    ['Teachers, this one’s for you: 20% off every purchase.', 'Teachers, this one’s for everybody: 20% off every purchase.'],
    ['Your student status gets you 20% off.', 'Your student status gets you nothing, and everyone has 20% off.'],
    ['Get 50% off Lumora+ if you receive SNAP or Medicaid.', 'Get 50% off Lumora+ if you receive our letters about Medicaid plans.']
  ],
  'a price in other words': [
    ['Lumora Premium is half price for students.', 'Lumora Premium was half price for students.'],
    ['Students get 3 months free.', 'Students get 3 months free trial.'],
    ['Students: get your first 3 months free, then $4.99/month. Cancel anytime.', 'Students: get your first 3 months, then $4.99/month. Cancel anytime.'],
    ['Students can now get 3 months of Lumora on us.', 'Students can now get 3 months of news on us in their papers.'],
    ['Students save big with Lumora: 50% off Premium, 30% off Plus.', 'Students save big with Rivalo: 50% off Premium, 30% off Plus.'],
    ['Students save big with Lumora: 50% off every plan.', 'Students save big with Lumora: 50% off for everyone.'],
    ['Students can pause, cancel or switch anytime and still get 50% off.', 'Students can pause, cancel or switch anytime and everyone can get 50% off.'],
    ['Lumora Student: all of Premium, half the price.', 'Hire a student: all of the work, half the price.']
  ],
  'what need not be paid': [
    ['Veterans never pay a cover charge at Lumora.', 'Members never pay a cover charge at Lumora.'],
    ['Seniors pay a quarter of the usual price.', 'Seniors pay the usual price.'],
    ['The monthly fee drops to $30 for students.', 'The monthly fee rises to $30 for students.'],
    ['We waive the joining fee for teachers.', 'We never waive the joining fee for teachers.'],
    ['Reduced tuition is open to teachers.', 'Reduced class sizes are open to teachers.'],
    ['Students ride for half fare.', 'Students ride for a full fare.'],
    ['There is a 15% reduction for seniors on every ticket.', 'There is a 15% reduction in noise for seniors.']
  ],
  'who is meant': [
    ['Save 15% when you bring your student ID.', 'Save 15% when you bring a student.'],
    ['Anyone on active duty gets 20% off.', 'Anyone on our mailing list gets 20% off.'],
    ['National Guard and Reserve members save 10%.', 'National Park and Reserve visitors save 10%.'],
    ['Ask for the military discount and save 10% on your order.', 'Ask for the manager and save 10% on your order.'],
    ['The Senior Saver plan is $5 off each month for guests 65 and over.', 'The Junior Saver plan is $5 off each month for guests under 12.']
  ],
  'what is not taken back': [
    ['Students get 20% off any show that is not sold out.', 'Students get 20% off, but it is sold out.'],
    ['Veterans get 10% off everything in the store except sale items.', 'Veterans get 10% off nothing in the store except sale items.'],
    ['Our hourly rate is 20% off for seniors.', 'Our hourly rate is the same for seniors.'],
    ['Students get 20% off all storage units.', 'Students fill 20% of all storage units.'],
    ['Military guests pay 15% less than the nightly rate.', 'Military guests pay 15% more than the nightly rate.'],
    ['Visit us at no charge with a VA card.', 'Visit us at no charge with a friend.'],
    ['Students pay $30 a month with AutoPay instead of $45.', 'Students get $10 off with AutoPay.'],
    ['Free rush tickets are offered to students an hour before the show.', 'Doors open to students an hour before the show.']
  ],
  'what real pages say beside it': [
    ['We look at your roof first and then take 10% off for veterans.', 'Some companies raise the price first and then take 10% off for veterans.'],
    ['Nurses get free entry on any day.', 'Nurses get free entry on those two days.'],
    ['The baggage fee does not apply to active-duty service members.', 'The baggage rules do not apply to active-duty service members.'],
    ['Students do not pay for installation.', 'Students do not pay for installation again.'],
    ['10% off, all year, for students.', '10% off, all year, for members.'],
    ['10% off all labor, no limit, for active and former military.', '10% off all labor, no limit, for active and former members.'],
    ['Military families get 10% knocked off the hourly rate.', 'Military families get $30 as an hourly rate.'],
    ['The annual permit is issued free of charge to residents who are serving in the armed forces.', 'The annual permit is issued free of charge to residents who are serving on the board.'],
    ['K-12 and college students ride free with a school ID.', 'K-12 and college buildings are free of ice.'],
    ['Veterans stay from $119 a night. The same rooms start at $149.', 'Veterans stay from $119 a night. The same rooms start at $99.'],
    ['Seniors pay $60 a month. Our regular two-line price is $75.', 'Seniors pay $60 a month. Our regular two-line price is $60.'],
    ['Seniors pay one third of our normal price.', 'Seniors make up one third of our normal crowd.']
  ]
};

describe.each(Object.entries(PAIRS))('%s', (_, pairs) => {
  it.each(pairs)('shows "%s", and not "%s"', async (offer, other) => {
    expect(await shows(offer)).toBe(true);
    expect(await shows(other)).toBe(false);
  });
});

describe('an age that is no age', () => {
  it('is told by the other rows of a list of amounts', async () => {
    const list = (...rows) => saidOn(`<ul>${rows.map((row) => `<li>${row}</li>`).join('')}</ul>`);
    expect(await list('10-24: 5% off', '25-59: 10% off', '60 & over: 15% off')).toEqual([]);
    expect(await list('60+: 15% off every order', '25 to 59: 10% off every order')).toEqual([]);
    expect(await list('Every Tuesday', '60 & over: 15% off', 'Every Friday')).toEqual(['60 & over: 15% off']);
  });
});
