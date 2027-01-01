/**
 * Tells a website that sells to people from one that sells only to other companies. Many names are used by two
 * companies: one makes bikes for people's homes, and another makes software for oil fields. Nobody has a subscription
 * of the second kind on their own list, so its page is not the one that was meant.
 */

/** What a page says when a person can buy, join, pay or visit. One of these is enough. */
const FOR_PEOPLE = [
  /\b(?:add to (?:cart|bag|basket)|(?:your|view|shopping|my) (?:cart|bag|basket)|cart|checkout)\b/,
  /\bgift(?:s| cards?)?\b/,
  /\b(?:app store|google play|(?:get|download) (?:the|our) (?:free )?app)\b/,
  /\b(?:free trial|try (?:it )?(?:for )?free|start (?:for )?free|try \w+ free)\b/,
  /\b(?:buy|get|book|reserve) (?:your )?tickets?\b|\bplan (?:your|a) (?:visit|trip)\b|\bbook now\b|\btrack (?:my |your )?(?:order|package)\b/,
  /\b(?:pay (?:(?:my |your |a )?bill|online)|open an account|start (?:or stop )?service|report (?:an )?outage|residential)\b/,
  /\b(?:(?:get started|sign up|join) (?:for )?free|families)\b/,
  /\b(?:find|choose|near) (?:a |your |my )?(?:store|gym|club|location|restaurant|studio|branch|me)\b/
];

/** What a page says when its customers are companies. */
const FOR_COMPANIES = [
  /\b(?:case stud(?:y|ies)|white ?papers?|webinars?)\b/,
  /\b(?:(?:request|book|schedule|get) a demo|contact sales|talk to (?:sales|an expert))\b/,
  /\b(?:industries|industry solutions|(?:our|all|explore) solutions|solutions)\b/,
  /\binvestors?\b|\btrade finance\b/,
  /\b(?:enterprises?|government)\b/
];

/**
 * True only when a page speaks of companies in two ways or more and of nothing that a person could do there.
 * @param {import('./html.mjs').Seen} seen
 */
export function isOnlyForCompanies(seen) {
  const all = [...seen.blocks, ...seen.links.map(({ words }) => words)].join(' \n ').toLowerCase();
  const fits = (ways) => ways.filter((way) => way.test(all)).length;
  return fits(FOR_COMPANIES) >= 2 && fits(FOR_PEOPLE) === 0;
}
