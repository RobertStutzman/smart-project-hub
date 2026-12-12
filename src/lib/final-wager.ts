export const FINAL_WAGER_SECONDS = 30;
export const FINAL_WAGER_LIMIT = 1_000_000;
export const FINAL_COMEBACK_MULTIPLIER = 1.5;

export function getFinalWagerOutcome(score: number, draft: number, comebackBonus: boolean) {
  const wager = Math.min(FINAL_WAGER_LIMIT, Math.max(0, score), Math.max(0, Math.trunc(draft)));
  const gain = comebackBonus ? Math.round(wager * FINAL_COMEBACK_MULTIPLIER) : wager;
  return { wager, gain, ifCorrect: score + gain, ifWrong: Math.max(0, score - wager) };
}
