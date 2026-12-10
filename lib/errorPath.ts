/** "PostCard ‹ FeedList ‹ Community" from a React component stack (its first named frames). */
export function componentPath(stack: string | null | undefined, max = 4): string | null {
  if (!stack) return null;
  const names: string[] = [];
  for (const line of stack.split('\n')) {
    const m = /^\s*(?:in |at )?([A-Z][A-Za-z0-9_$]*)/.exec(line);
    if (m && !names.includes(m[1]) && !['View', 'Text', 'Animated', 'Pressable'].includes(m[1])) names.push(m[1]);
    if (names.length >= max) break;
  }
  return names.length ? names.join(' ‹ ') : null;
}
