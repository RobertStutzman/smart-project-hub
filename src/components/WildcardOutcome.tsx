import { useEffect, useState } from "react";
import { readWildcardOutcome } from "@/lib/game.functions";
import { wildcardOutcomeText, type WildcardOutcome } from "@/lib/wildcards";

export function WildcardOutcomeCard({
  roomId,
  startedAt,
  wildcard,
  className = "",
}: {
  roomId: string;
  startedAt: string | null;
  wildcard: string | null;
  className?: string;
}) {
  const [outcome, setOutcome] = useState<WildcardOutcome | null>(null);
  useEffect(() => {
    if (!startedAt || (wildcard !== "heist" && wildcard !== "saboteur")) return;
    let cancelled = false;
    void readWildcardOutcome({ data: { roomId, startedAt } })
      .then((result) => {
        if (!cancelled) setOutcome(result);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [roomId, startedAt, wildcard]);

  if (!outcome) return null;
  return (
    <aside
      role="status"
      className={`rounded-xl border border-amber-300/60 bg-slate-950 px-4 py-3 text-amber-100 ${className}`}
    >
      <div className="text-xs font-bold uppercase tracking-wider text-amber-300">
        {outcome.type === "heist" ? "Heist" : "Saboteur revealed"}
      </div>
      <div className="font-display font-black">{wildcardOutcomeText(outcome)}</div>
    </aside>
  );
}
