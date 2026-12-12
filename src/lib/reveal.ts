type RankedPlayer = {
  id: string;
  score: number;
  current_round_score?: number;
};

export function revealRanks(players: RankedPlayer[], player: RankedPlayer) {
  const beforeScore = player.score - (player.current_round_score ?? 0);
  return {
    before:
      1 +
      players.filter(
        (p) => p.id !== player.id && p.score - (p.current_round_score ?? 0) > beforeScore,
      ).length,
    after: 1 + players.filter((p) => p.id !== player.id && p.score > player.score).length,
  };
}
