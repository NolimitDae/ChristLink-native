/**
 * Lists a member has already seen this session (feed, prayer wall), so switching tabs or filters shows them at once and
 * refreshes behind. Memory only, never written to the device, and emptied as soon as a different person (or nobody) is
 * signed in. Public lists that should survive a restart use lib/viewCache.ts.
 */
let owner: string | null = null;
let lists = new Map<string, unknown>();

function own(userId: string | null | undefined): void {
  const next = userId ?? null;
  if (next === owner) return;
  owner = next;
  lists = new Map();
}

export function peekMember<T>(userId: string | null | undefined, key: string): T | null {
  own(userId);
  return (lists.get(key) as T | undefined) ?? null;
}

export function putMember(userId: string | null | undefined, key: string, value: unknown): void {
  own(userId);
  lists.set(key, value);
}
