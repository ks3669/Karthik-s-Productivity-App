/** Somebody asked their computer or phone for less movement. */
export const isStill = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
