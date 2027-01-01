/**
 * Which guesser this is. Raise it whenever it answers anything differently: new models, another list, another rule. Then
 * the statements that are already on a device are read once more by themselves (`reading.ts`). `guesser.test.ts` tells when
 * it was forgotten.
 */
export const GUESSER_VERSION = 1;
