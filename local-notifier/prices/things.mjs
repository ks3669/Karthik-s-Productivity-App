/**
 * What shops put before an offer and what changes nothing in it: the things they sell, and the reason why they give it.
 *
 * No list can hold the names of all things that are sold, and it needs none: in a few places of a sentence a word can
 * only name a thing. 'Haircuts, perms and blowouts are $5 off' is such a place, and so is 'From pencils to projectors'.
 * There any word passes, as long as what stands there is built like the name of a thing and not like something told.
 */

/** People who speak, what they do, and the little words between them. With one of these it is no name of a thing. */
const TELLS = new RegExp(`^(?:${[
  'i|we|you|he|she|it|they|me|us|him|them|who|whom|whose|which|that|this|these|those|what|when|where|why|how|if|whether|not|no|never|none|nobody|nothing|neither|nor|but|yet|though|although|because|since|until|till|unless|while|there|then|than|so|as|here',
  'was|were|be|been|being|am|is|are|do|did|does|done|has|have|had|having|can|could|may|might|must|shall|should|will|would|lets?|makes?|made',
  'says?|said|tells?|told|thinks?|thought|believes?|knows?|knew|hears?|heard|reads?|writes?|wrote|insists?|jokes?|claims?|swears?|swore|guess|bets?|doubts?|denies|deny|argues?|hopes?|feels?|felt|holds?|held|pretends?|assumes?|suggests?|hints?|goes|went|wants?|wishes|wish|needs?|asks?|dreamt|sworn|meant|means?'
].join('|')})$`);
/** These end with an 's' and stand before the thing that they describe. */
const DESCRIBES = /(?:ss|us|['’]s|s['’])$|^(?:sports|goods|news|arts|crafts|swiss|plus|always|kids|mens|womens|sales)$/;
const IS_OURS = /^(?:(?:all|any|both) (?:of )?)?(?:our|the|all|any|your|every|each) /;

/** True for the name of a thing in one to four words: 'smoked brisket', 'kayak tours'. A plural or a verb in its middle is a sentence of its own. */
function isThing(words) {
  const all = words.split(' ');
  return all.length <= 4 && all.every((word, at) => /^\p{L}[\p{L}'&-]*$/u.test(word) && !TELLS.test(word) &&
    (at === all.length - 1 || !word.endsWith('s') || DESCRIBES.test(word)) &&
    (at === 0 || !/[a-z]{2}ed$/.test(word) || /ly$/.test(all[at - 1])));
}

/** 'Haircuts, perms and blowouts', 'our sourdough and pastries', 'fly-fishing charters'. */
function areThings(words) {
  const items = words.replace(IS_OURS, '').split(/, (?:and |or |& )?| (?:and|or|&|plus) /);
  return items.length <= 6 && items.every(isThing);
}

/** What tells something else than an offer, in the few words before a colon. */
const IS_TOLD = /\b(?:headlines?|satir\w*|parod\w*|hypothe\w*|samples?|examples?|placeholders?|templates?|drafts?|quiz\w*|trivia|riddles?|questions?|competit\w*|rivals?|leaflets?|brochures?|flyers?|posters?|gossip|hearsay|legends?|fiction\w*|fantasy|fables?|histor\w*|archive\w*|flashback|throwback|yesterday\w*|obsolete|outdated|old|past|previous\w*|former\w*|last|elsewhere|others?|opinions?|comments?|reviews?|testimonials?|letters?|quotes?|ideas?|suggest\w*|polls?|surveys?|tests?|demos?|texts?|scripts?|captions?|screenshots?|transcripts?|interviews?|wanted|goals?|visions?|someday|future|next|expired|retired|closed|ended)\b/;
const MOST_LEAD = 7;

/**
 * What is left of the words before an offer once all of it is taken away that only names what is sold.
 * @param {string} before  In small letters, up to the group or the price.
 * @param {string[]} [names]  How this company is called, in letters. 'Lumora's tutor' is like 'our tutor'.
 */
export function withoutThings(before, names = []) {
  const low = before.replace(/’/g, "'");
  // 'Bingo, brunch and bargains: ', 'Stretch your ramen money: get '
  const colon = low.lastIndexOf(': ');
  const lead = low.slice(0, Math.max(0, colon));
  if (colon > 0 && !/[.!?:;]/.test(lead) && lead.split(' ').length <= MOST_LEAD && !IS_TOLD.test(lead)) return low.slice(colon + 2);
  // 'From pencils to projectors, '
  const [, from, to, rest] = /^from ([^,:;.!?]+) to ([^,:;.!?]+), (.*)$/.exec(low) ?? [];
  if (from && isThing(from) && isThing(to)) return rest;
  const [, first] = /^([^ ]+)'s /.exec(low) ?? [];
  const own = first && names.includes(first.replace(/[^\p{L}\p{N}]/gu, '')) ? `our ${low.slice(first.length + 3)}` : low;
  // 'Our sourdough and pastries are ', 'Lumora's tutor is ', and 'Firehouse, precinct or ambulance, ' before the group.
  const [, things, end] = /^(.+?)( (?:is|are)(?: (?:now|all|always|also|only|just|both|up to))* ?|, )$/.exec(own) ?? [];
  const isMany = things && (IS_OURS.test(things) || / (?:and|or|&) /.test(things) || end !== ', ');
  return isMany && areThings(things) ? '' : low;
}

/** Why somebody does it, before and behind a whole offer. What is thought here is no doubt about the offer itself. */
const THANKS = '(?:(?:our|a|you|many|sincere|special|big|heartfelt) )*(?:thank[- ]yous?|thanks|gratitude|appreciation|respect|support)';
const CARE = '(?:(?:really|truly|all|deeply|strongly) )?(?:love|believe|care|support|know|value|appreciate|respect|understand|think|want|admire|honor|are (?:proud|grateful|thankful|passionate))';
const BEFORE = [
  new RegExp(`^(?:(?:here )?at [a-z0-9]+, )?we ${CARE}\\b[^:;.!?]*?,? (?:which|that|this)(?: is|'s) why (?=\\S)`, 'i'),
  /^(?:and |so )?(?:that|this|which)(?: is|'s) why (?=\S)/i,
  new RegExp(`^because (?:you|we ${CARE}|teachers|students|nurses|veterans|education|learning|service|every \\w+ matters)\\b[^:;.!?,]*, (?=\\S)`, 'i'),
  new RegExp(`^(?:to|as) (?:say|show|give|express|a|an|our)\\b (?:\\w+ )?${THANKS}\\b[^:;.!?,]*, (?=\\S)`, 'i')
];
const BEHIND = new RegExp(` because (?:we ${CARE}|you(?:'ve| have)? (?:deserve|give|work|serve|matter|do|earned|make)|(?:education|learning|knowledge|service|(?:your|their) (?:work|service)|teachers|students|nurses|veterans) (?:matters?|is|are|deserves?))\\b[^:;.!?]*(?=[.!]*$)`, 'i');
const IS_NO_REASON = /\b(?:no longer|used to|ended|expired|closed|until|would|might|if|(?<!be |have )(?:sold|stopped)|[$€£\d%])/i;

/** A sentence without the reason for its offer: 'Because you give so much, teachers get 30% off.' */
export function withoutReason(said) {
  const plain = said.replace(/[’‘]/g, "'");
  for (const way of [...BEFORE, BEHIND]) {
    const [reason] = way.exec(plain) ?? [];
    if (reason && !IS_NO_REASON.test(reason)) {
      const rest = said.replace(said.substr(plain.indexOf(reason), reason.length), '');
      return rest[0].toUpperCase() + rest.slice(1);
    }
  }
  return said;
}
