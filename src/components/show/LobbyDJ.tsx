import { useEffect, useRef, useState, useContext } from "react";
import { loadLobby } from "@/lib/show.functions";
import type { BoothLine } from "@/lib/show-lines";
import { duckAmbience, unduckAmbience } from "@/lib/ambience-engine";
import { duckMusic, resumeAudioContext } from "@/lib/sound-engine";
import { Library } from "./Booth";
import { RecordMeter } from "./Director";

let mic: HTMLAudioElement | undefined;
export function primeMic() {
  resumeAudioContext();
  mic ??= new Audio();
  if (mic.paused) {
    mic.src =
      "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQIAAACAgA==";
    void mic.play().catch(() => {});
  }
}
export function LobbyDJ({
  room,
  count,
  muted,
  unmute,
}: {
  room: { roomCode: string; hostSessionId: string };
  count: number;
  muted: boolean;
  unmute: () => void;
}) {
  const [lines, set] = useState<BoothLine[]>();
  const library = useContext(Library);
  const [cue, show] = useState<BoothLine>();
  const [blocked, block] = useState(false);
  const players = useRef(count);
  players.current = count;
  const retry = useRef(() => {}),
    skip = useRef(() => {});
  const turn = useRef(0);
  const seen = useRef(new Set<string>());
  useEffect(() => {
    let live = true;
    const refresh = () =>
      void loadLobby({
        data: { roomCode: room.roomCode, hostSessionId: room.hostSessionId },
      })
        .then((r) => {
          if (live) set(r);
        })
        .catch(() => {
          if (live) set([]);
        });
    refresh();
    const timer = setInterval(refresh, 18000000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [room]);
  const pool = lines?.length === 0 ? library : lines;
  useEffect(() => {
    if (muted || !pool?.length) return;
    const audio = (mic ??= new Audio());
    let active = true,
      timer = 0,
      id = 0;
    function clear() {
      id++;
      window.clearTimeout(timer);
      audio.onended = audio.onerror = null;
      audio.pause();
      duckMusic(false);
      unduckAmbience();
      show(undefined);
      block(false);
    }
    function next() {
      if (!active) return;
      const n = turn.current;
      const key = !lines?.length
        ? n
          ? "idle_interject"
          : "intro_hype"
        : !n
          ? "welcome_intros"
          : players.current
            ? "idle_generic"
            : n === 1
              ? "opener_lines"
              : n % 2
                ? "idle_generic"
                : "idle_empty";
      const group = pool!.filter(
        (c) => c.moment === key && c.voice === "standard",
      );
      if (!group.length) return;
      let fresh = group.filter((c) => !seen.current.has(c.text));
      if (!fresh.length) {
        group.forEach((c) => seen.current.delete(c.text));
        fresh = group;
      }
      const line = fresh[Math.floor(Math.random() * fresh.length)];
      const done = () => {
        clear();
        turn.current++;
        timer = window.setTimeout(next, n === 0 ? 3800 : 12000);
      };
      skip.current = done;
      function play() {
        clear();
        const token = id;
        audio.src = line.url;
        audio.onended = done;
        audio.onerror = done;
        timer = window.setTimeout(done, 20000);
        void audio
          .play()
          .then(() => {
            if (!active || token !== id) return;
            seen.current.add(line.text);
            duckMusic(true);
            duckAmbience(0.24);
            show(line);
          })
          .catch((e) => {
            if (!active || token !== id) return;
            if (e.name === "NotAllowedError") {
              window.clearTimeout(timer);
              block(true);
            } else done();
          });
      }
      retry.current = play;
      play();
    }
    next();
    return () => {
      active = false;
      clear();
      audio.removeAttribute("src");
      audio.load();
    };
  }, [pool, muted]);
  return (
    <>
      <div className="booth-dj">
        {cue && mic ? (
          <RecordMeter key={cue.url} audio={mic} />
        ) : (
          <div className="miles" aria-hidden>
            <i />
          </div>
        )}
      </div>
      {(cue || blocked || muted) && (
        <aside className="presenter on-air" data-line="welcome">
          <div>
            <strong>DJ MILES</strong>
            <p role="status">{cue?.text ?? "Ready for sound?"}</p>
          </div>
          <button
            onClick={() => {
              if (muted) {
                primeMic();
                unmute();
              } else if (blocked) {
                resumeAudioContext();
                retry.current();
              } else skip.current();
            }}
          >
            {cue ? "Skip ›" : "Enable sound"}
          </button>
        </aside>
      )}
    </>
  );
}
