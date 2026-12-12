import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import {
  ANSWER_LETTERS,
  AnswerGrid,
  AnswerStatus,
  type AnswerIndex,
} from "@/components/AnswerGrid";
import { RoundRecap } from "@/components/host/RoundRecap";

export const Route = createFileRoute("/preview-gameplay")({
  head: () => ({
    meta: [
      { title: "Gameplay preview — Beat the Drop" },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: GameplayPreview,
});

const ANSWERS = ["Jupiter", "Saturn", "Earth", "Neptune"];
const PLAYERS = [
  { id: "1", nickname: "Delta", avatar_url: null, score: 3950 },
  { id: "2", nickname: "Charlie", avatar_url: null, score: 3420 },
  { id: "3", nickname: "Bravo", avatar_url: null, score: 2690 },
  { id: "4", nickname: "Alpha", avatar_url: null, score: 2205 },
];

function GameplayPreview() {
  const [selected, setSelected] = useState<AnswerIndex | null>(null);
  const [recap, setRecap] = useState<"ready" | "running" | "done">("ready");

  return (
    <main className="min-h-[100dvh] bg-slate-950 px-4 py-7 text-white sm:px-8 sm:py-10">
      <h1 className="mx-auto mb-6 max-w-6xl font-display text-3xl font-black sm:text-4xl">
        Gameplay preview
      </h1>
      <div className="mx-auto grid max-w-6xl items-start gap-6 lg:grid-cols-[minmax(0,23rem)_minmax(0,1fr)]">
        <section>
          <h2 className="mb-2 text-sm font-bold text-slate-300">Player phone</h2>
          <div className="grid gap-2 rounded-2xl border border-white/15 bg-[#302446] p-3">
            <div className="flex min-h-11 items-center justify-between rounded-xl border border-white/20 bg-white/10 px-3">
              <span className="font-bold">Delta</span>
              <span className="font-mono text-sm font-bold text-amber-200">3,950 pts</span>
            </div>
            <div className="flex items-center justify-between px-1 text-sm font-bold">
              <span className="text-slate-200">Q2 · Round 2</span>
              <span className="font-mono text-amber-200">18s</span>
            </div>
            <p className="rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-base font-bold">
              Which planet has the shortest day in our solar system?
            </p>
            <AnswerStatus
              message={
                selected === null
                  ? "Tap an answer"
                  : `Locked in · ${ANSWER_LETTERS[selected]} · Tap to change`
              }
              tone={selected === null ? "neutral" : "saved"}
            />
            <AnswerGrid labels={ANSWERS} selectedIndex={selected} onPick={setSelected} />
          </div>
        </section>
        <section>
          <h2 className="mb-2 text-sm font-bold text-slate-300">Host TV</h2>
          <div className="h-[30rem] overflow-hidden rounded-2xl border border-white/15">
            {recap === "running" ? (
              <RoundRecap
                players={PLAYERS}
                roundNumber={1}
                onContinue={async () => setRecap("done")}
              />
            ) : (
              <div className="grid h-full place-items-center bg-[radial-gradient(ellipse_at_top,#302044,#0b0811_72%)] p-4 text-center">
                <div>
                  {recap === "done" && (
                    <p className="mb-4 font-display text-3xl font-black uppercase">Round 2</p>
                  )}
                  <button
                    type="button"
                    onClick={() => setRecap("running")}
                    className="min-h-11 rounded-xl bg-amber-300 px-5 py-2 font-bold text-slate-950"
                  >
                    {recap === "done" ? "Replay recap" : "Play round recap"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
