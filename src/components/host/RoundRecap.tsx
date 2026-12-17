import { RoundEntry, Presenter } from "../show/Director";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { Leaderboard } from "./Leaderboard";

const RECAP_MS = 7000;

type Props = {
  players: ComponentProps<typeof Leaderboard>["players"];
  previous?: Record<string, number>;
  roundNumber: number;
  isFinal?: boolean;
  onContinue: () => Promise<void>;
};

export function RoundRecap({ previous = {}, players, roundNumber, isFinal, onContinue }: Props) {
  const [seconds, setSeconds] = useState(RECAP_MS / 1000);
  const [continuing, setContinuing] = useState(false);
  const [failed, setFailed] = useState(false);
  const advancing = useRef(false);
  const continueRef = useRef(onContinue);
  useEffect(() => {
    continueRef.current = onContinue;
  }, [onContinue]);

  async function advance() {
    if (advancing.current) return;
    advancing.current = true;
    setContinuing(true);
    setFailed(false);
    try {
      await continueRef.current();
    } catch {
      advancing.current = false;
      setContinuing(false);
      setFailed(true);
    }
  }

  useEffect(() => {
    const deadline = performance.now() + RECAP_MS;
    const tick = window.setInterval(() => {
      setSeconds(Math.max(0, Math.ceil((deadline - performance.now()) / 1000)));
    }, 200);
    const handoff = window.setTimeout(() => {
      window.clearInterval(tick);
      void advance();
    }, RECAP_MS);
    return () => {
      window.clearInterval(tick);
      window.clearTimeout(handoff);
    };
  }, []);

  const sorted = [...players].sort((a, b) => b.score - a.score);
  const newLeader = sorted[0] && previous[sorted[0].id] > 1;
  const reaction = newLeader
    ? "lead"
    : (["oneUp", "twoUp", "threeUp", "fourUp"] as const)[roundNumber - 1];

  return (
    <section className="studio recap">
      <div className="chart">
        <strong>
          Round 0{roundNumber} &nbsp; / &nbsp; {newLeader ? "New leader" : "Standings"}
        </strong>
        <div tabIndex={0}>
          {sorted.map((p, i) => {
            const gain = (previous[p.id] ?? i + 1) - i - 1;
            return (
              <div
                className="rank"
                data-rise={gain > 0}
                style={{ animationDelay: Math.min(7, i) * 55 + "ms" }}
                key={p.id}
              >
                <b>{i + 1}</b>
                <span>{p.nickname}</span>
                <small>{gain > 0 ? "▲ " + gain : gain < 0 ? "▼ " + -gain : ""}</small>
                <b>{p.score.toLocaleString()}</b>
              </div>
            );
          })}
        </div>
      </div>
      {reaction && <Presenter key={reaction} line={reaction} />}
      {seconds <= 3 && !isFinal && !failed && <RoundEntry round={roundNumber + 1} />}
      <footer className="mx-auto flex w-full max-w-4xl shrink-0 flex-wrap items-center justify-between gap-3 border-t border-white/15 pt-4">
        <p className="text-sm font-semibold text-white/85 sm:text-base">
          {failed
            ? "Couldn’t start the next round."
            : continuing
              ? "Starting…"
              : `${isFinal ? "Final round" : `Round ${roundNumber + 1}`} starts in ${seconds}s`}
        </p>
        <button
          type="button"
          data-host-primary="true"
          disabled={continuing}
          onClick={() => void advance()}
          className="min-h-11 rounded-xl bg-amber-300 px-5 py-2 text-sm font-black text-slate-950 disabled:opacity-65"
        >
          {failed ? "Try again" : "Continue"}
        </button>
      </footer>
    </section>
  );
}
