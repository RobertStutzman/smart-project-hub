import { useEffect, useRef, useState } from "react";
import { emitDebug } from "@/lib/debug-bus";
import { play } from "@/lib/sound-engine";

const BEAT_MS = 1000;
const COUNTDOWN_MS = 3 * BEAT_MS;

export function IntroStage({ onDone }: { onDone: () => void }) {
  const [count, setCount] = useState(3);
  const onDoneRef = useRef(onDone);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const startedAt = performance.now();
    let timeout: number;
    let cancelled = false;
    let previousCount = 0;

    void import("@/lib/elf-voice").then(({ silenceFor }) => {
      const remaining = COUNTDOWN_MS - (performance.now() - startedAt);
      if (!cancelled && remaining > 0) silenceFor(remaining);
    });

    function advanceCountdown() {
      const elapsed = performance.now() - startedAt;
      const beat = Math.floor(elapsed / BEAT_MS);
      const nextCount = Math.max(0, 3 - beat);

      if (nextCount === 0) {
        setCount(0);
        onDoneRef.current();
        return;
      }

      if (nextCount !== previousCount) {
        if (previousCount === 0) emitDebug({ type: "countdown.show", kind: "intro-321" });
        previousCount = nextCount;
        setCount(nextCount);
        play("tick");
      }

      timeout = window.setTimeout(
        advanceCountdown,
        (beat + 1) * BEAT_MS - (performance.now() - startedAt),
      );
    }

    timeout = window.setTimeout(advanceCountdown, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, []);

  return (
    <div className="absolute inset-0 grid place-items-center bg-slate-950 text-amber-300">
      {count > 0 && (
        <div
          role="timer"
          aria-label="Game starts in"
          data-testid={`intro-count-${count}`}
          className="select-none font-display text-[min(62vw,58svh)] font-black leading-none tabular-nums"
        >
          {count}
        </div>
      )}
    </div>
  );
}
