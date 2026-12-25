import type { KeyboardEvent, SyntheticEvent } from 'react';

/**
 * Makes words inside a sentence work like a button: `<span className="row-title" {...pressable(open)}>`.
 * A real button is one block. A long title in it would push away what belongs right behind its last word.
 */
export function pressable(run: (event: SyntheticEvent<HTMLElement>) => void) {
  return {
    role: 'button',
    tabIndex: 0,
    onClick: run,
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.target !== event.currentTarget || event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault();
      run(event);
    }
  } as const;
}
