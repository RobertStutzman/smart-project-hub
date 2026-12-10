// Reject unreliable clock samples rather than shifting an active countdown
// after the device clock changes or a request stalls on a poor connection.
export function estimateServerClockOffset(sentAt: number, receivedAt: number, serverTime: number) {
  if (![sentAt, receivedAt, serverTime].every(Number.isFinite)) return null;
  const elapsed = receivedAt - sentAt;
  if (elapsed < 0 || elapsed > 2000) return null;
  return serverTime - (sentAt + elapsed / 2);
}

export function applyPlayerToStandings<T extends { id: string; score: number }>(
  players: T[],
  next: T & { is_audience: boolean },
): T[] {
  const remaining = players.filter((player) => player.id !== next.id);
  return next.is_audience ? remaining : [...remaining, next].sort((a, b) => a.score - b.score);
}

// Wildcard intros are 13 seconds so they must not be treated as clock skew.
export function questionReadSecondsLeft(startsAt: number, serverNow: number) {
  const seconds = (startsAt - serverNow) / 1000;
  return Number.isFinite(seconds) && seconds > 0 && seconds <= 20 ? seconds : 0;
}
