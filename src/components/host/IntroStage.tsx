import { useEffect, useRef, useState } from "react";
import { emitDebug } from "@/lib/debug-bus";
import { play } from "@/lib/sound-engine";
import { COUNTDOWN_DIGITS, playCountdownVoice } from "@/lib/countdown-voice";
import { silenceFor } from "@/lib/elf-voice";

const BEAT_MS = 1000;
const COUNTDOWN_MS = COUNTDOWN_DIGITS.length * BEAT_MS;

export function IntroStage({ onDone }: { onDone: () => void }) {
  const [count, setCount] = useState<number>(3);
  const onDoneRef = useRef(onDone);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const startedAt = performance.now();
    let timeout: number;
    let previousCount = 0;
    let stopVoice: (() => void) | undefined;
    silenceFor(COUNTDOWN_MS);

    function advanceCountdown() {
      const elapsed = performance.now() - startedAt;
      const beat = Math.floor(elapsed / BEAT_MS);
      const nextCount = COUNTDOWN_DIGITS[beat];

      if (!nextCount) {
        setCount(0);
        onDoneRef.current();
        return;
      }

      if (nextCount !== previousCount) {
        if (previousCount === 0) emitDebug({ type: "countdown.show", kind: "intro-321" });
        previousCount = nextCount;
        setCount(nextCount);
        stopVoice?.();
        const remaining = (beat + 1) * BEAT_MS - elapsed;
        stopVoice = playCountdownVoice(nextCount, remaining / 1000);
        if (!stopVoice) play("tick");
        emitDebug({ type: "countdown.beat", digit: nextCount, voiced: Boolean(stopVoice) });
      }

      timeout = window.setTimeout(
        advanceCountdown,
        (beat + 1) * BEAT_MS - (performance.now() - startedAt),
      );
    }

    timeout = window.setTimeout(advanceCountdown, 0);
    return () => {
      window.clearTimeout(timeout);
      stopVoice?.();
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
