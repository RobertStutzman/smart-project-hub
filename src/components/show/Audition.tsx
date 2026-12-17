import { nightTracks, cues } from "@/lib/miles";
import { useState } from "react";
import { matchesMoment } from "@/lib/booth-drafts";
type Clip = { id: string; label: string; storage_path: string; signedUrl: string | null };
export function Audition({ clips }: { clips: Clip[] }) {
  const [moment, choose] = useState("intro_hype");
  const [pos, set] = useState(0);
  const [open, toggle] = useState(false);
  const pool = clips.filter((c) => matchesMoment(c.storage_path, moment));
  const clip = pool[pos % pool.length];
  return (
    <details
      className="rounded-2xl border border-border p-5"
      onToggle={(e) => toggle(e.currentTarget.open)}
    >
      <summary className="cursor-pointer font-bold">
        DJ booth · Audition recordings and review the new set
      </summary>
      {open && (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div>
            <select
              aria-label="Game moment"
              className="rounded-lg bg-card p-3"
              value={moment}
              onChange={(e) => {
                choose(e.target.value);
                set(0);
              }}
            >
              {Object.keys(cues).map((m) => (
                <option key={m} value={m}>
                  {cues[m]}
                </option>
              ))}
            </select>
            {clip ? (
              <div className="mt-4 space-y-3">
                <small>
                  {clip.storage_path.split("/")[0]} · {(pos % pool.length) + 1} of {pool.length}{" "}
                  catalog entries
                </small>
                <p>{clip.label}</p>
                {clip.signedUrl ? (
                  <audio
                    className="w-full"
                    controls
                    key={clip.id}
                    preload="none"
                    src={clip.signedUrl}
                  />
                ) : (
                  <p>Audio link unavailable</p>
                )}
                <button className="rounded-full border px-4 py-2" onClick={() => set(pos + 1)}>
                  Next recording
                </button>
              </div>
            ) : (
              <p>No catalog entries for this moment.</p>
            )}
          </div>
          <div>
            <strong>After Hours · PG-13</strong>
            <p className="text-sm text-muted-foreground">
              Listen to the original takes. Playback uses no voice credits.
            </p>
            {nightTracks
              .filter((t) => t.moment === moment)
              .map(({ text: d, file }) => {
                const take = pool.find(
                  (c) => c.label === d && c.storage_path === "persona/" + file,
                );
                return (
                  <div key={d} className="mt-3 border-t border-border pt-3">
                    <p>{d}</p>
                    {take?.signedUrl ? (
                      <audio controls preload="none" className="mt-2 w-full" src={take.signedUrl} />
                    ) : (
                      <small>Awaiting private media import</small>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      )}
    </details>
  );
}
