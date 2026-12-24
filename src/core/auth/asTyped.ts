/**
 * For passwords, passphrases, keys and names. They count exactly as typed, so nothing is corrected and
 * no capital letter is added. And no spell check: in some browsers it sends the words to a server.
 */
export const AS_TYPED = { spellCheck: false, autoCapitalize: 'none', autoCorrect: 'off' } as const;
