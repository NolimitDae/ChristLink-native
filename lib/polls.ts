/** Event poll rules shared by the create form and the event page (server: backend/src/modules/polls). */
export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 6;

/** A question with 2-6 choices; returns the cleaned poll or an error message. */
export function cleanPoll(question: string, options: string[]): { question: string; options: string[] } | string {
  const q = question.trim();
  const opts = [...new Set(options.map(o => o.trim()).filter(Boolean))];
  if (!q) return 'Ask a question';
  if (opts.length < POLL_MIN_OPTIONS) return `Add at least ${POLL_MIN_OPTIONS} different choices`;
  if (opts.length > POLL_MAX_OPTIONS) return `Up to ${POLL_MAX_OPTIONS} choices`;
  return { question: q, options: opts };
}
