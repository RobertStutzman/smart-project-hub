// Shared normalization for question-text duplicate detection.
// Lowercase, trim, collapse whitespace, strip punctuation so that
// "Who painted the Mona Lisa?" matches "who painted the mona lisa".
export function dedupeKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\p{P}\p{S}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Normalize an answer string for bucketing semantic-duplicate candidates.
// Same shape as dedupeKey but kept as a separate name so the intent at the
// call-site is obvious.
export function normalizeAnswer(s: string): string {
  return dedupeKey(s);
}

// Prefer unseen wording within the existing difficulty and category selection.
// Keep a legal fallback for very small custom packs.
export function freshWording<T extends { question_text: string }>(
  pool: T[],
  history: { question_text: string }[],
) {
  const key = (q: T | { question_text: string }) => dedupeKey(q.question_text) || q.question_text;
  const seen = new Set(history.map(key));
  const unique = [
    ...new Map(
      pool
        .slice()
        .reverse()
        .map((q) => [key(q), q]),
    ).values(),
  ].reverse();
  const fresh = unique.filter((q) => !seen.has(key(q)));
  return fresh.length ? fresh : unique;
}
