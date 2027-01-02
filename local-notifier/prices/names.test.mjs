import { describe, expect, it } from 'vitest';
import { companyIn, companyOf, hostIn, isNamed, isNamedLonger, shortNamesOf, slugOf, wordsOf } from './names.mjs';

const page = (title, ...names) => ({ title, names });

describe('names of companies and their addresses', () => {
  it('finds the part of a host that belongs to one company', () => {
    expect(['www.spotify.com', 'open.spotify.com', 'spotify.com', 'shop.fernwood.co.uk', 'www.fernwood.com.au', 'fernwood.myshopify.com'].map(companyOf))
      .toEqual(['spotify.com', 'spotify.com', 'spotify.com', 'fernwood.co.uk', 'fernwood.com.au', 'fernwood.myshopify.com']);
    // A country with the kind of place before it is an ending of two parts, whether it is on the list or not.
    expect(['fernwood.co.ke', 'www.fernwood.com.gr', 'a.b.fernwood.gov.ng', 'fernwood.ke', 'go.fernwood.tv', 'fernwood.co'].map(companyOf))
      .toEqual(['fernwood.co.ke', 'fernwood.com.gr', 'fernwood.gov.ng', 'fernwood.ke', 'fernwood.tv', 'fernwood.co']);
  });

  it('writes a name as it would stand in an address', () => {
    expect(['Anytime Fitness', 'The Economist', 'Barnes & Noble', 'AT&T', "Trader Joe's", '24 Hour Fitness', '7-Eleven', 'Disney+', 'Pokémon', 'Fernwood Books, Inc.', 'Яблоко'].map(slugOf))
      .toEqual(['anytimefitness', 'economist', 'barnesandnoble', 'att', 'traderjoes', '24hourfitness', '7eleven', 'disneyplus', 'pokemon', 'fernwoodbooks', '']);
  });

  it('knows a name that is an address itself', () => {
    expect(['Booking.com', 'www.care.com', 'Fernwood', 'Dr. Martens', 'St.John'].map(hostIn)).toEqual(['booking.com', 'care.com', '', '', '']);
  });

  it('takes off what was bought, and never the whole name', () => {
    expect(['Spotify Premium', 'Headspace App', 'Premium', 'Max Premium', 'Planet Fitness Membership'].map(companyIn)).toEqual(['Spotify', 'Headspace', 'Premium', 'Max Premium', 'Planet Fitness']);
  });

  it('makes a long name short as an address does', () => {
    expect(['The New York Times', 'Fernwood & Sons Book Club', 'Anytime Fitness'].map(shortNamesOf)).toEqual([['nytimes', 'nyt'], ['fsbclub', 'fsbc'], []]);
  });

  it('compares words without signs, accents and endings', () => {
    expect(wordsOf('The Café & Bar, LLC')).toEqual(['cafe', 'bar']);
  });
});

describe('whether a page belongs to a company', () => {
  it.each([
    ['Spotify', page('Spotify - Web Player: Music for everyone')],
    ['Ironwood Fitness', page('Home | Ironwood Fitness')],
    ['Ironwood Fitness', page('Welcome to Ironwood Fitness')],
    ['Ironwood Fitness', page('Ironwood Fitness in Tucson, AZ')],
    ['Ironwood Fitness', page('Ironwood Fitness Gyms: Join Today')],
    ['Ironwood', page('Climb with us', 'Ironwood')],
    ['Fernwood+', page('Fernwood+ Membership | Start today')],
    ['Day Lamp', page('Light for life', 'Day Lamp | Your Light for Life')],
    ['Ironwood', page('Ironwood Official Site')],
    ['Amazon', page('Amazon.com. Spend less. Smile more.')],
    ['Disney Plus', page('Disney+ | Stream now')],
    ['Barnes and Noble', page('Books | Barnes & Noble®')],
    ['The Glasshouse Museum', page('Glasshouse Museum')]
  ])('sees %s in its own page', (name, seen) => {
    expect(isNamed(seen, name)).toBe(true);
  });

  it.each([
    ['Ting', page('Fiber for US Cities | Ting Internet'), true],
    ['Orangetheory', page('Workout | Orangetheory Fitness'), true],
    ['Ironwood Fitness', page('Ironwood Fitness Equipment Supply'), true],
    ['Ironwood', page('Ironwood Forge | Hand-made gates', 'Ironwood Forge'), false],
    ['Calm', page('Keep Calm Mobile'), false]
  ])('sees in %s a name that goes on, and never takes it for the exact one', (name, seen, isLonger) => {
    expect([isNamed(seen, name), isNamedLonger(seen, name)]).toEqual([false, isLonger]);
  });

  it.each([
    ['Ironwood Fitness', page('Ironwood Forge | Hand-made gates', 'Ironwood Forge')],
    ['Anytime Fitness', page('Anytime Plumbing')],
    ['Calm', page('Keeping calmer waters clean')],
    ['Ironwood', page('')]
  ])('does not see %s where it is not', (name, seen) => {
    expect([isNamed(seen, name), isNamedLonger(seen, name)]).toEqual([false, false]);
  });
});
