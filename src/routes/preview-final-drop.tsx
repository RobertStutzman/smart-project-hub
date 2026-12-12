import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { FinalWagerStage } from "@/components/host/FinalStages";
import { PlayerWagerStage } from "@/components/play/PlayerWagerStage";

export const Route = createFileRoute("/preview-final-drop")({
  head: () => ({
    meta: [
      { title: "Final Drop preview — Beat the Drop" },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: FinalDropPreview,
});

const SAMPLE_SCORES = [
  ["Delta", 3950],
  ["Charlie", 3420],
  ["Bravo", 2690],
  ["Alpha", 2205],
] as const;

function FinalDropPreview() {
  const [run, setRun] = useState(0);
  return (
    <main className="min-h-[100dvh] bg-slate-950 px-4 py-7 text-white sm:px-8 sm:py-10">
      <header className="mx-auto mb-6 flex max-w-6xl flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-black sm:text-4xl">Final Drop preview</h1>
          <p className="mt-1 text-sm text-slate-300">Try a wager with sample scores.</p>
        </div>
        <button
          type="button"
          onClick={() => setRun((value) => value + 1)}
          className="min-h-11 rounded-xl border border-white/25 px-4 py-2 text-sm font-bold"
        >
          Reset preview
        </button>
      </header>
      <WagerDemo key={run} />
    </main>
  );
}

function WagerDemo() {
  const [draft, setDraft] = useState(0);
  const [locked, setLocked] = useState<number | null>(null);
  const players = SAMPLE_SCORES.map(([nickname, score], index) => ({
    id: nickname,
    nickname,
    score,
    is_audience: false,
    final_locked_at: index < 3 || locked !== null ? "2026-01-01T00:00:00Z" : null,
  }));

  return (
    <div className="mx-auto grid max-w-6xl items-start gap-6 lg:grid-cols-[minmax(0,23rem)_minmax(0,1fr)]">
      <section>
        <h2 className="mb-2 text-sm font-bold text-slate-300">Player phone</h2>
        <PlayerWagerStage
          score={SAMPLE_SCORES[3][1]}
          wagerDraft={draft}
          setWagerDraft={setDraft}
          comebackBonus
          locked={locked !== null}
          lockedWager={locked ?? 0}
          onLock={async (wager) => {
            setLocked(wager);
            return wager;
          }}
        />
      </section>
      <section>
        <h2 className="mb-2 text-sm font-bold text-slate-300">Host TV</h2>
        <div className="h-[26rem] overflow-hidden rounded-2xl border border-white/15">
          <FinalWagerStage players={players} silent />
        </div>
      </section>
    </div>
  );
}
