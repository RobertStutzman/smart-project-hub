import { useEffect, useRef, useState, type ComponentProps } from "react";
import { Leaderboard } from "./Leaderboard";

const RECAP_MS = 7000;

type Props = {
  players: ComponentProps<typeof Leaderboard>["players"];
  roundNumber: number;
  isFinal?: boolean;
  onContinue: () => Promise<void>;
};

export function RoundRecap({ players, roundNumber, isFinal, onContinue }: Props) {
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

  return (
    <section className="flex h-full min-h-0 flex-col gap-5 bg-[radial-gradient(ellipse_at_top,#302044,#0b0811_72%)] px-4 py-5 text-white sm:gap-6 sm:px-8 sm:py-8">
      <header className="mx-auto w-full max-w-4xl">
        <p className="text-xs font-bold uppercase tracking-widest text-amber-300">
          Round {roundNumber} complete
        </p>
        <h2 className="mt-1 font-display text-4xl font-black uppercase leading-none sm:text-6xl">
          Standings
        </h2>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <Leaderboard players={players} />
      </div>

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
