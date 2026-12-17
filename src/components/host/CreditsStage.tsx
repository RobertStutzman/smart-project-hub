import { useState } from "react";
import { Presenter } from "../show/Director";
type Player = {
  id: string;
  nickname: string;
  score: number;
  avatar_url: string | null;
  best_streak?: number;
  fastest_count?: number;
  correct_count?: number;
  wrong_count?: number;
  is_audience: boolean;
};

export function CreditsStage({
  players,
  onPlayAgain,
}: {
  players: Player[];
  onPlayAgain: () => Promise<unknown>;
}) {
  const [status, setStatus] = useState<"ready" | "pending" | "failed">("ready");
  async function rematch() {
    if (status === "pending") return;
    setStatus("pending");
    try {
      await onPlayAgain();
    } catch {
      setStatus("failed");
    }
  }
  const names = players.filter((p) => !p.is_audience).sort((a, b) => b.score - a.score);
  return (
    <section className="studio credits">
      <div className="wall">
        <strong>Hosted by DJ Miles</strong>
        <h1>
          BEAT THE <span>DROP</span>
        </h1>
        <p>
          {names.length > 1 && names[0].score > names[1].score
            ? "Second place was " + (names[0].score - names[1].score) + " pts away. Run it back?"
            : "Same crew. One more spin?"}
        </p>
        <div className="lineup" tabIndex={0}>
          {names.map((p) => p.nickname).join("   •   ")}
        </div>
      </div>
      <Presenter line="bye" />
      <nav className="deck">
        <button data-host-primary="true" disabled={status === "pending"} onClick={rematch}>
          {status === "pending"
            ? "Opening room…"
            : status === "failed"
              ? "Retry rematch"
              : "Rematch ↻"}
        </button>
      </nav>
    </section>
  );
}
