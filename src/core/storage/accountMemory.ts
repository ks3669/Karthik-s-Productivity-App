// The signed-in account's workspace, as JSON text. It lives in this tab only and is never
// written to disk from here. Text keeps callers from changing a stored value by accident.
let owner: string | null = null;
const values = new Map<string, string>();

export function readMemory(uid: string, base: string): string | undefined {
  return uid === owner ? values.get(base) : undefined;
}

export function writeMemory(uid: string, base: string, json: string): void {
  if (uid !== owner) values.clear();
  owner = uid;
  values.set(base, json);
}

export function dropMemory(uid: string, base: string): void {
  if (uid === owner) values.delete(base);
}

export function clearMemory(): void {
  owner = null;
  values.clear();
}
