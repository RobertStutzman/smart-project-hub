import { Check, LoaderCircle, X } from "lucide-react";
import { Haptics } from "@/hooks/use-haptics";
import { play } from "@/lib/sound-engine";

export const ANSWER_LETTERS = ["A", "B", "C", "D"] as const;
export type AnswerIndex = 0 | 1 | 2 | 3;

export function AnswerStatus({
  message,
  tone = "neutral",
}: {
  message: string;
  tone?: "neutral" | "saved" | "error";
}) {
  const color =
    tone === "saved"
      ? "border-emerald-300/40 bg-emerald-950 text-emerald-100"
      : tone === "error"
        ? "border-rose-300/40 bg-rose-950 text-rose-100"
        : "border-white/15 bg-slate-950/75 text-slate-100";
  return (
    <div
      role="status"
      data-tone={tone}
      className={`flex min-h-11 shrink-0 items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold ${color}`}
    >
      {tone === "saved" && <Check aria-hidden="true" className="size-4 shrink-0" />}
      {message}
    </div>
  );
}

type TileAvatar = { id: string; nickname: string; avatar_url: string | null };

type Props = {
  disabled?: boolean;
  labels?: [string, string, string, string] | string[];
  droppedIndexes?: number[];
  hideDropped?: boolean;
  selectedIndex?: number | null;
  pendingIndex?: number | null;
  correctIndex?: number | null;
  onPick: (index: AnswerIndex) => void;
  /** Avatars to show on each tile (others' live picks). */
  avatarsByIndex?: TileAvatar[][];
  /** Optional override for the A/B/C/D badges (used by Mirror wildcard). */
  letterOverrides?: readonly string[];
};

export function AnswerGrid({
  disabled,
  labels,
  droppedIndexes = [],
  hideDropped = false,
  selectedIndex = null,
  pendingIndex = null,
  correctIndex = null,
  onPick,
  avatarsByIndex,
  letterOverrides,
}: Props) {
  const letters = letterOverrides ?? ANSWER_LETTERS;
  return (
    <div className="grid w-full shrink-0 gap-2">
      {letters.map((letter, i) => {
        const dropped = droppedIndexes.includes(i);
        if (dropped && hideDropped) return null;
        const selected = selectedIndex === i;
        const pending = pendingIndex === i;
        const inactive = dropped || disabled || pendingIndex !== null;
        const isCorrect = correctIndex === i;
        const isWrongReveal = correctIndex !== null && correctIndex !== undefined && !isCorrect;
        const tileAvatars = avatarsByIndex?.[i] ?? [];
        return (
          <button
            key={letter}
            type="button"
            disabled={inactive}
            aria-pressed={selected}
            data-dropped={dropped}
            data-result={isCorrect ? "correct" : isWrongReveal ? "wrong" : undefined}
            aria-busy={pending || undefined}
            onClick={() => {
              Haptics.tap();
              play("tap");
              onPick(i as AnswerIndex);
            }}
            className={`relative flex min-h-14 w-full touch-manipulation items-center gap-3 rounded-xl border-2 px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 active:enabled:bg-slate-700 ${
              dropped
                ? "border-slate-600 bg-slate-950/70 text-slate-300"
                : isCorrect || selected
                  ? "border-emerald-300 bg-emerald-950 text-emerald-50"
                  : pending
                    ? "border-amber-300 bg-amber-950 text-amber-50"
                    : isWrongReveal
                      ? "border-slate-700 bg-slate-950/70 text-slate-300"
                      : "border-slate-500 bg-slate-900 text-white hover:enabled:bg-slate-800"
            }`}
          >
            <span
              className={`grid size-8 shrink-0 place-items-center rounded-lg font-mono text-sm font-black ${
                !dropped && (isCorrect || selected)
                  ? "bg-emerald-200 text-emerald-950"
                  : pending
                    ? "bg-amber-200 text-amber-950"
                    : "bg-slate-700 text-white"
              }`}
            >
              {letter}
            </span>
            <span
              className={`min-w-0 flex-1 wrap-anywhere text-base font-bold leading-snug ${dropped ? "line-through" : ""}`}
            >
              {labels?.[i] ?? letter}
            </span>
            {dropped ? (
              <span className="flex shrink-0 items-center gap-1 text-xs font-semibold">
                <X aria-hidden="true" className="size-4" />
                Eliminated
              </span>
            ) : pending ? (
              <LoaderCircle
                aria-label="Saving"
                className="size-5 shrink-0 motion-safe:animate-spin"
              />
            ) : selected ? (
              <Check aria-hidden="true" className="size-5 shrink-0" />
            ) : null}

            {tileAvatars.length > 0 && !dropped && (
              <div className="flex flex-wrap items-center gap-1">
                {tileAvatars.slice(0, 6).map((p) => (
                  <div
                    key={p.id}
                    title={p.nickname}
                    className="h-5 w-5 overflow-hidden rounded-full ring-1 ring-border animate-scale-in"
                  >
                    {p.avatar_url ? (
                      <img
                        src={p.avatar_url}
                        alt={p.nickname}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="grid h-full w-full place-items-center bg-muted text-[9px] font-black text-muted-foreground">
                        {p.nickname.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                  </div>
                ))}
                {tileAvatars.length > 6 && (
                  <div className="text-[10px] font-black text-muted-foreground">
                    +{tileAvatars.length - 6}
                  </div>
                )}
              </div>
            )}
          </button>
        );
      })}
    </div>
  );
}
