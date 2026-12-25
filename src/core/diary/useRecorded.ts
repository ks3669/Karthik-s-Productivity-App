import { useLayoutEffect, useRef, useState } from 'react';
import type { DiaryDetails } from '../../domain/diary/actions';
import { keepDetails, safely, withDetails } from './record';

/**
 * What to write for a function, by its name. It gets the same as the function, right before it runs,
 * and can give back what to write once the function has given its answer.
 */
export type Recorders<T> = {
  [K in keyof T]?: T[K] extends (...args: infer Args) => infer Answer
    ? (...args: Args) => void | ((answer: Answer) => void) : never;
};
type AnyFunction = (...args: unknown[]) => unknown;

/**
 * Adds lines in the diary to functions that a press leads to. The functions get and give the same as
 * before, also when the diary fails.
 */
export function withRecorders<T extends object>(latest: () => T, recorders: Recorders<T>): Partial<T> {
  const recorded: Record<string, AnyFunction> = {};
  for (const [name, before] of Object.entries(recorders) as [string, AnyFunction][]) {
    recorded[name] = (...args) => {
      let after: unknown;
      safely(() => { after = before(...args); })();
      const answer = (latest() as Record<string, AnyFunction>)[name](...args);
      safely(() => { if (typeof after === 'function') after(answer); })();
      return answer;
    };
  }
  return recorded as Partial<T>;
}

/**
 * The same for everything that a hook gives to a page. The functions are made once, so they stay the
 * same from one drawing of the page to the next. `latest` holds what the hook has right now, and
 * `afterChange` runs something once the change is there.
 */
export function useRecorded<T extends P, P extends object>(
  hook: T, recorders: (latest: () => P, afterChange: (run: () => void) => void) => Recorders<P>
): T {
  const latest = useRef<P>(hook);
  const waiting = useRef<(() => void)[]>([]);
  useLayoutEffect(() => {
    latest.current = hook;
    if (waiting.current.length) waiting.current.splice(0).forEach((run) => safely(run)());
  }, [hook]);
  const [recorded] = useState(() => {
    const now = () => latest.current;
    return withRecorders(now, recorders(now, (run) => { waiting.current.push(keepDetails(run)); }));
  });
  return { ...hook, ...recorded };
}

/**
 * The same functions for a part of the screen that uses them too. Whatever they write says that they were
 * pressed there. Everything that is not a function stays as it is.
 */
export function pressedIn<T extends object>(from: NonNullable<DiaryDetails['from']>, given: T): T {
  return Object.fromEntries(Object.entries(given).map(([name, value]) => [
    name, typeof value === 'function' ? (...args: unknown[]) => withDetails({ from }, () => (value as AnyFunction)(...args)) : value
  ])) as T;
}
