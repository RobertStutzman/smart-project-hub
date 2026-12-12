// Shared wildcard helpers — used on host, player and server.

export type Wildcard =
  | "lightning"
  | "double_or_nothing"
  | "first_blood"
  | "underdog"
  | "saboteur"
  | "glitch"
  | "roast"
  | "sudden_drop"
  | "mirror"
  | "heist"
  | "blackout";

export type WildcardOutcome =
  | { type: "heist"; leader: string; winner: string | null; amount: number }
  | { type: "saboteur"; player: string; fooled: number; points: number };

export function wildcardOutcomeText(outcome: WildcardOutcome): string {
  if (outcome.type === "heist") {
    return outcome.winner
      ? `${outcome.winner} stole ${outcome.amount} pts from ${outcome.leader}`
      : "No points stolen";
  }
  return `${outcome.player} fooled ${outcome.fooled} ${outcome.fooled === 1 ? "player" : "players"} · +${outcome.points} pts`;
}

export const WILDCARD_RULES: Record<Wildcard, string> = {
  lightning: "8 seconds · Double points",
  double_or_nothing: "Right: double points · Wrong: −150",
  first_blood: "Only the fastest correct answer scores",
  underdog: "Last place plays for double",
  saboteur: "One player gets a decoy · +200 per wrong guess",
  glitch: "Watch the edges · Answer normally",
  roast: "Vote for a player · Winner gets 500",
  sudden_drop: "Two answers · 12 seconds · 1.5× points",
  mirror: "Letters shuffled · Read the answers",
  heist: "Leader misses? Fastest correct challenger steals 50",
  blackout: "Question hidden for 5 seconds · Listen up",
};

/** Full deck — per-game we shuffle and deal first 4 into Q5/10/15/20. */
export const WILDCARD_DECK: Wildcard[] = [
  "lightning",
  "double_or_nothing",
  "first_blood",
  "underdog",
  "saboteur",
  "glitch",
  "roast",
  "sudden_drop",
  "mirror",
  "heist",
  "blackout",
];

/** Pre-question announcer explainer lines. One picked randomly per round. */
export const WILDCARD_EXPLAINERS: Record<Wildcard, string[]> = {
  lightning: [
    "Lightning round! Eight seconds on the clock and double the points. Move fast.",
    "Lightning strikes — answers go up, the clock goes down. Eight seconds, double points.",
  ],
  double_or_nothing: [
    "Double or Nothing. Get it right, your points double. Get it wrong, you lose a hundred and fifty.",
    "Double or Nothing! Big reward, real penalty. Only lock in if you're sure.",
  ],
  first_blood: [
    "First Blood. Only the fastest correct answer scores anything. Don't think — strike.",
    "First Blood round. The quickest right answer takes the points. Everyone else gets nothing.",
  ],
  underdog: [
    "Underdog round. Whoever is in last place plays for double points. Time to make a move.",
    "Underdog Boost — the player at the bottom of the board gets double if they nail it.",
  ],
  saboteur: [
    "Saboteur! Check your phone for a private decoy.",
    "One player gets a decoy and earns two hundred per wrong guess.",
  ],
  glitch: [
    "Glitch! The edges light up. Answers work as usual.",
    "Glitch detected! Keep your eyes on the answers.",
  ],
  roast: [
    "Roast Vote! No right answer here — just vote for the player who fits the prompt best.",
    "Time to roast. Read the prompt, pick a player. The most-voted name wins five hundred.",
  ],
  sudden_drop: [
    "Sudden Drop! Only two answers, twelve seconds, one and a half times the points. Coin flip — go.",
    "Sudden Drop round. We've eliminated two answers already. Pick the right one of the two.",
  ],
  mirror: [
    "Mirror Round! The letter labels are scrambled. Read the answers, not the letters.",
    "Mirror Round — A, B, C, D are out of order. Focus on the words, not the badge.",
  ],
  heist: [
    "Heist! If the leader misses, the fastest correct challenger steals fifty.",
    "Leader, get it right to keep your points. Everyone else, be first to steal fifty.",
  ],
  blackout: [
    "Blackout Round! The question stays hidden — listen carefully, then lock it in.",
    "Blackout. You won't see the question for five seconds — your ears do the work.",
  ],
};

export function pickExplainer(w: Wildcard): string {
  const lines = WILDCARD_EXPLAINERS[w] ?? [];
  if (lines.length === 0) return "";
  return lines[Math.floor(Math.random() * lines.length)];
}

/** Deterministic Fisher-Yates from a string seed. */
function seededShuffle<T>(arr: T[], seed: string): T[] {
  const out = arr.slice();
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  for (let i = out.length - 1; i > 0; i--) {
    h = (Math.imul(h, 1103515245) + 12345) >>> 0;
    const j = h % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Deck for a given room — shuffled once per game from the room id. */
export function wildcardDeckForRoom(roomId: string): Wildcard[] {
  return seededShuffle(WILDCARD_DECK, roomId);
}

/** Mirror round: deterministic A/B/C/D permutation derived from question seed. */
export function mirrorLetters(seed: string | null | undefined): [string, string, string, string] {
  const base = ["A", "B", "C", "D"];
  if (!seed) return base as [string, string, string, string];
  const shuffled = seededShuffle(base, `mirror:${seed}`);
  return shuffled as [string, string, string, string];
}
