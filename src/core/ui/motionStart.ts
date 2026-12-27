import { askAgain } from '../utils/askAgain';

let isHere = false;

/** What makes windows and rows fade. It comes a moment after the page. */
export const loadMotion = () =>
  askAgain(() => import('./motionFeatures')).then((m) => {
    isHere = true;
    return m.default;
  });

/**
 * How something looks before it fades in. Until the file above is here nothing moves, and a window that
 * starts invisible would stay invisible. So it is simply there.
 */
export const fadesFrom = <T>(start: T): T | false => isHere && start;
