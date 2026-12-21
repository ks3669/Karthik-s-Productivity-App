// Only share work while identical requests overlap in this server process.
// The account is part of the key and never sent to the model.
const pending = new Map();

export function runOnce(userId, task, input, generate) {
  const key = JSON.stringify([userId, task, input]);
  const existing = pending.get(key);
  if (existing) return existing;
  const work = Promise.resolve().then(() => generate(input)).finally(() => pending.delete(key));
  pending.set(key, work);
  return work;
}
