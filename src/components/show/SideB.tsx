import { computeAsymDeltas } from "@/lib/asymmetry";
import { useState } from "react";
import type { AsymFormat, AsymSubmissionPayload as Entry } from "@/lib/asymmetry";

export function Line({ prompt, ending }: { prompt: string; ending: string }) {
  const [a, b] = prompt.split(/_{2,}/);
  return (
    <>
      {a}
      {b === undefined ? " " : ""}
      <em>{ending || "____"}</em>
      {b}
    </>
  );
}
export function ballot(entries: Record<string, Entry>) {
  return Object.entries(entries)
    .filter(([, s]) => s.text)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, s], i) => ({ key, label: String.fromCharCode(65 + i), text: s.text! }));
}
export function Mixer({ pick }: { pick: (side: "agree" | "disagree" | null) => void }) {
  const [level, set] = useState(0);
  function mix(n: number) {
    set(n);
    pick(n < -10 ? "agree" : n > 10 ? "disagree" : null);
  }
  return (
    <div className="mix">
      <small>Smaller side wins big</small>
      <div className="decks">
        {["Agree", "Disagree"].map((s, i) => (
          <button
            key={s}
            aria-pressed={i ? level > 10 : level < -10}
            onClick={() => mix(i ? 100 : -100)}
          >
            {s}
          </button>
        ))}
      </div>
      <input
        aria-label="Crossfader"
        type="range"
        min="-100"
        max="100"
        value={level}
        onChange={(e) => mix(+e.target.value)}
      />
      <p>Slide or tap a side. Keep it quiet.</p>
    </div>
  );
}
export function SideResult({
  fmt,
  entries,
  id,
  votes,
  source,
}: {
  fmt: string | null;
  entries: Record<string, Entry>;
  id: string;
  votes: Record<string, string | number>;
  source: string | null;
}) {
  const side = entries[id]?.choice;
  const sides = Object.values(entries).filter((v) => v.choice);
  const team = sides.filter((v) => v.choice === side).length;
  const tricked = Object.entries(votes).filter(
    ([voter, v]) => voter !== source && source && Number(v) !== entries[source]?.lieIndex,
  ).length;
  const points =
    fmt && id ? computeAsymDeltas(fmt as AsymFormat, [id], source, entries, votes)[id] : 0;
  const story = source ? entries[source] : undefined;
  const guess = votes[id];
  const lie = source ? entries[source]?.lieIndex : undefined;
  const truth = fmt === "two_truths";
  const n = Object.values(votes).filter((v) => v === id).length;
  return (
    <section className="side-panel receipt" data-side={side} role="status">
      <small>{side ? "Hold your screen up" : truth ? "Lie detector" : "Your airplay"}</small>
      <strong>
        {side ??
          (fmt === "hot_take"
            ? "No pick"
            : truth
              ? lie == null
                ? "No lie filed"
                : id === source
                  ? "Your bluff"
                  : guess == null
                    ? "No vote"
                    : +guess === lie
                      ? "Caught it"
                      : "Fooled"
              : n + " vote" + (n === 1 ? "" : "s"))}
      </strong>
      <b className="paycheck">+{points} pts</b>
      <p>
        {side
          ? team +
            " of " +
            sides.length +
            " on your side. " +
            (team * 2 === sides.length
              ? "Separate checks, please."
              : points
                ? "Small crowd. Big payday."
                : "Congratulations, you’re popular.")
          : truth && lie != null
            ? id === source
              ? tricked
                ? tricked + " fooled. Put that on your résumé."
                : "Your poker face came with subtitles."
              : story?.statements?.[lie]
                ? "The lie was “" + story.statements[lie] + "”"
                : "The lie was #" + (lie + 1)
            : entries[id]?.text
              ? n > 1
                ? "Your fan club needs a treasurer."
                : n
                  ? "One vote. A cult classic."
                  : "A tough crowd. Blame the acoustics."
              : "Catch the reveal on TV."}
      </p>
      {entries[id]?.text && <q>{entries[id].text}</q>}
    </section>
  );
}
export const directions: Record<AsymFormat, string> = {
  hot_take: "Pick a side. The smaller crowd wins big.",
  two_truths: "Mark a lie. Everyone else plays detective.",
  crowd_pleaser: "Write a one-liner. Win the room.",
  finish_sentence: "Fill the blank. Make it hurt.",
};
