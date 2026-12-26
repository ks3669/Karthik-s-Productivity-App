/** The same for each of a few things. Unlike `map`, the type knows that as many come out as went in. */
export function each<const All extends readonly unknown[], Made>(
  all: All, make: (one: All[number]) => Made
): { [Place in keyof All]: Made } {
  return all.map(make) as { [Place in keyof All]: Made };
}
