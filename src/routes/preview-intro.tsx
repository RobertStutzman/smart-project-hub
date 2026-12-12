import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { IntroStage } from "@/components/host/IntroStage";
import { prepareCountdownVoice } from "@/lib/countdown-voice";

export const Route = createFileRoute("/preview-intro")({
  head: () => ({ meta: [{ title: "Countdown preview — Beat the Drop" }] }),
  component: PreviewIntro,
});

function PreviewIntro() {
  const [done, setDone] = useState(true);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let mounted = true;
    void prepareCountdownVoice().then(() => {
      if (mounted) setReady(true);
    });
    return () => {
      mounted = false;
    };
  }, []);
  return (
    <div className="fixed inset-0">
      {done ? (
        <div
          data-testid="intro-done"
          className="grid h-full place-items-center bg-slate-950 text-white"
        >
          <div className="text-center">
            <p className="text-2xl font-bold">Game start countdown</p>
            <button
              className="mt-6 rounded-full bg-amber-300 px-5 py-2 font-bold text-slate-950"
              disabled={!ready}
              onClick={() => setDone(false)}
            >
              Play countdown
            </button>
          </div>
        </div>
      ) : (
        <IntroStage onDone={() => setDone(true)} />
      )}
    </div>
  );
}
