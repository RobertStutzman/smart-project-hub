import { Check, LockKeyhole } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Haptics } from "@/hooks/use-haptics";
import {
  FINAL_COMEBACK_MULTIPLIER,
  FINAL_WAGER_LIMIT,
  FINAL_WAGER_SECONDS,
  getFinalWagerOutcome,
} from "@/lib/final-wager";

type Props = {
  score: number;
  wagerDraft: number;
  setWagerDraft: (n: number) => void;
  locked: boolean;
  lockedWager: number;
  comebackBonus?: boolean;
  onLock: (wager: number) => Promise<number>;
};

const PRESETS = [
  { label: "25%", fraction: 0.25 },
  { label: "50%", fraction: 0.5 },
  { label: "All in", fraction: 1 },
] as const;
type Choice = (typeof PRESETS)[number]["label"] | "Custom";

export function PlayerWagerStage({
  score,
  wagerDraft,
  setWagerDraft,
  locked,
  lockedWager,
  comebackBonus = false,
  onLock,
}: Props) {
  const max = Math.min(FINAL_WAGER_LIMIT, Math.max(0, score));
  const [choice, setChoice] = useState<Choice | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const submitting = useRef(false);
  const customInput = useRef<HTMLInputElement>(null);
  const confirmed = locked || saved !== null;
  const outcome = getFinalWagerOutcome(
    score,
    locked ? lockedWager : (saved ?? wagerDraft),
    comebackBonus,
  );
  const [startMs] = useState(() => Date.now());
  const [now, setNow] = useState(startMs);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    if (choice === "Custom") {
      customInput.current?.focus();
      customInput.current?.select();
    }
  }, [choice]);

  const secondsLeft = Math.max(0, Math.ceil(FINAL_WAGER_SECONDS - (now - startMs) / 1000));
  const timeLeft = Math.max(0, 1 - (now - startMs) / (FINAL_WAGER_SECONDS * 1000));

  async function lock() {
    if (submitting.current || confirmed) return;
    submitting.current = true;
    setSaving(true);
    setFailed(false);
    try {
      setSaved(await onLock(outcome.wager));
      Haptics.lock();
    } catch {
      setFailed(true);
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  return (
    <section className="space-y-3 rounded-2xl border border-amber-300/35 bg-[radial-gradient(ellipse_at_top,#342641,#100f1c_70%)] p-3 text-white sm:p-4">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-3xl font-black leading-none sm:text-4xl">Final Drop</h2>
          <p className="mt-1 text-sm text-white/75">
            Your score <strong className="text-white">{score.toLocaleString()}</strong>
          </p>
        </div>
        <div
          role="timer"
          aria-label="Wager time remaining"
          className={`rounded-lg border border-white/15 px-2.5 py-1.5 font-mono text-xl font-black tabular-nums ${secondsLeft <= 5 && !confirmed ? "text-rose-300" : "text-amber-200"}`}
        >
          {secondsLeft}s
        </div>
      </header>

      <div aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-white/15">
        <div
          className="h-full rounded-full bg-amber-300 transition-[width]"
          style={{ width: `${timeLeft * 100}%` }}
        />
      </div>

      {confirmed ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-300/40 bg-emerald-950 px-3 py-2 text-emerald-100"
        >
          <Check aria-hidden="true" className="size-5 shrink-0" />
          <div>
            <p className="font-bold">Wager locked · {outcome.wager.toLocaleString()} pts</p>
            <p className="text-sm">Waiting for the final question</p>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-bold">Choose your wager</h3>
            <span className="font-mono text-lg font-bold text-amber-200">
              {outcome.wager.toLocaleString()} pts
            </span>
          </div>
          <div role="group" aria-label="Wager presets" className="grid grid-cols-4 gap-1.5">
            {PRESETS.map(({ label, fraction }) => (
              <button
                key={label}
                type="button"
                aria-pressed={choice === label}
                disabled={saving}
                onClick={() => {
                  Haptics.tap();
                  setChoice(label);
                  setWagerDraft(Math.min(max, Math.floor(score * fraction)));
                }}
                className="min-h-11 rounded-lg border border-white/25 bg-slate-900 px-1.5 text-sm font-bold aria-pressed:border-amber-300 aria-pressed:bg-amber-300 aria-pressed:text-slate-950"
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={choice === "Custom"}
              disabled={saving}
              onClick={() => setChoice("Custom")}
              className="min-h-11 rounded-lg border border-white/25 bg-slate-900 px-1 text-sm font-bold aria-pressed:border-amber-300 aria-pressed:bg-amber-300 aria-pressed:text-slate-950"
            >
              Custom
            </button>
          </div>
          {choice === "Custom" && (
            <label className="flex items-center justify-between gap-2 text-sm font-semibold">
              <span>Points to wager</span>
              <input
                ref={customInput}
                type="number"
                inputMode="numeric"
                min={0}
                max={max}
                step={1}
                disabled={saving}
                value={outcome.wager}
                onChange={(event) =>
                  setWagerDraft(
                    getFinalWagerOutcome(score, Number(event.currentTarget.value), false).wager,
                  )
                }
                className="min-h-11 w-28 rounded-lg border border-white/25 bg-slate-950 px-2 font-mono text-base text-white"
              />
            </label>
          )}
        </div>
      )}

      <div role="group" aria-label="Projected final scores" className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-emerald-300/30 bg-emerald-950 px-3 py-2">
          <p className="text-sm font-bold text-emerald-200">If correct</p>
          <p className="font-mono text-xl font-black tabular-nums">
            {outcome.ifCorrect.toLocaleString()}
          </p>
          <p className="text-xs text-emerald-100">
            +{outcome.gain.toLocaleString()} pts
            {comebackBonus ? ` · ${FINAL_COMEBACK_MULTIPLIER}× boost` : ""}
          </p>
        </div>
        <div className="rounded-xl border border-rose-300/30 bg-rose-950 px-3 py-2">
          <p className="text-sm font-bold text-rose-200">If wrong</p>
          <p className="font-mono text-xl font-black tabular-nums">
            {outcome.ifWrong.toLocaleString()}
          </p>
          <p className="text-xs text-rose-100">
            {outcome.wager > 0 ? "−" : ""}
            {outcome.wager.toLocaleString()} pts
          </p>
        </div>
      </div>

      {!confirmed && (
        <>
          {failed && (
            <p role="alert" className="text-sm font-bold text-rose-200">
              Wager not saved. Try again if time is left.
            </p>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => void lock()}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-amber-300 px-3 py-2 font-display text-lg font-black text-slate-950 disabled:opacity-70"
          >
            <LockKeyhole aria-hidden="true" className="size-4" />
            {saving ? "Saving wager…" : `Lock wager · ${outcome.wager.toLocaleString()} pts`}
          </button>
        </>
      )}
    </section>
  );
}
