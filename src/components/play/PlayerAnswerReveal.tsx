import { WILDCARD_RULES, type Wildcard } from "@/lib/wildcards";

export function PlayerAnswerReveal({
  correct,
  answer,
  points,
  score,
  rank,
  wildcard,
}: {
  correct: boolean | null;
  answer: string | null;
  points: number;
  score: number;
  rank: { before: number; after: number } | null;
  wildcard: string | null;
}) {
  const rule =
    wildcard && wildcard !== "heist" && wildcard !== "saboteur"
      ? WILDCARD_RULES[wildcard as Wildcard]
      : null;

  return (
    <section
      aria-label="Your answer result"
      className={`shrink-0 space-y-3 rounded-2xl border px-4 py-4 ${
        correct === true
          ? "border-emerald-300/60 bg-emerald-950 text-emerald-50"
          : "border-white/25 bg-slate-950 text-white"
      }`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-2xl font-black">
          {correct === true
            ? "Correct"
            : correct === false
              ? "Incorrect"
              : answer && wildcard !== "saboteur"
                ? "No answer locked"
                : "Round result"}
        </h2>
        <p className="font-mono text-xl font-black tabular-nums">
          {points > 0 ? "+" : ""}
          {points.toLocaleString()} pts
        </p>
      </div>
      {answer && (
        <p className="text-sm">
          <span className="text-white/75">Correct answer</span> <strong>{answer}</strong>
        </p>
      )}
      <div className="flex flex-wrap justify-between gap-2 border-t border-white/20 pt-3 text-sm">
        <span>
          Total <strong>{score.toLocaleString()}</strong>
        </span>
        {rank && (
          <span>
            Rank{" "}
            <strong>
              {rank.before === rank.after ? `#${rank.after}` : `#${rank.before} → #${rank.after}`}
            </strong>
          </span>
        )}
      </div>
      {rule && <p className="text-sm font-semibold text-amber-200">{rule}</p>}
    </section>
  );
}
