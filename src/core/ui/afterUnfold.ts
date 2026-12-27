/** A little longer than something takes to unfold. Before that its end is not where it will be. */
const UNFOLDED_MS = 340;

/**
 * Calls `then` once the `Unfold` around `part` has opened, for example to bring its end into sight. A phone
 * that is stuck starts to open it late, so a set time alone comes too early there. Returns how to call it off.
 */
export function afterUnfold(part: () => Element | null | undefined, then: () => void): () => void {
  let isOff = false;
  const timer = window.setTimeout(() => {
    const moving = part()?.closest('.unfold')?.getAnimations?.() ?? [];
    if (!moving.length) return then();
    void Promise.allSettled(moving.map(({ finished }) => finished)).then(() => {
      if (!isOff) then();
    });
  }, UNFOLDED_MS);
  return () => {
    isOff = true;
    window.clearTimeout(timer);
  };
}
