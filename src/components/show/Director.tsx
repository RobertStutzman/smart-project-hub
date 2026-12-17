import { speechShape } from "@/lib/speech-shape";
import { useRecording } from "./Booth";
import { useEffect, useRef, useState } from "react";
import { playEvent, isMuted, decodeAudioClip } from "@/lib/sound-engine";
import clips from "./clips.json";

type Line = keyof typeof clips;
type Sting = "hit" | "rise" | "champ" | "pulse";

export function sting(id: Sting) {
  if (isMuted()) return;
  return playEvent(
    ({ hit: "reveal", rise: "round_intro", champ: "victory", pulse: "reveal" } as const)[id],
  );
}
const moments: Record<Line, string> = {
  welcome: "intro_hype",
  drop: "question_open",
  two: "round_transition",
  three: "round_transition",
  four: "round_transition",
  lead: "leader_changed",
  oneUp: "round_recap",
  twoUp: "round_recap",
  threeUp: "round_recap",
  fourUp: "round_recap",
  final: "final_hype",
  winner: "winner",
  bye: "credits_open",
};
export function Presenter({
  line,
  limit,
  muted = false,
  returning = false,
}: {
  line: Line;
  limit?: number;
  muted?: boolean;
  returning?: boolean;
}) {
  const [visible, setVisible] = useState(true);
  const clip = clips[line];
  const quick = ["drop", "two", "three", "four"].includes(line);
  const duration =
    limit ?? (quick ? 2800 : line === "welcome" ? 5700 : line === "bye" ? 5200 : 5100);
  const { cue, audio } = useRecording(
    returning ? "rematch" : moments[line],
    visible && !muted,
    quick,
    line === "welcome" ? 100 : 320,
    duration - (line === "welcome" ? 180 : 400),
  );
  useEffect(() => {
    if (!visible) return;
    const deadline = setTimeout(() => setVisible(false), duration);
    const skip = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "MediaPlayPause") {
        e.preventDefault();
        setVisible(false);
      }
    };
    window.addEventListener("keydown", skip);
    return () => {
      clearTimeout(deadline);
      window.removeEventListener("keydown", skip);
    };
  }, [duration, visible]);
  const dj = audio ? (
    <RecordMeter audio={audio} guest={cue?.voice === "sasha"} />
  ) : (
    <div className="miles" aria-hidden>
      <i />
    </div>
  );
  const booth = ["welcome", "drop", "two", "three", "four"].includes(line);
  const stageHost = <div className="booth-dj">{dj}</div>;
  if (!visible) return line === "welcome" ? stageHost : null;
  return (
    <>
      {booth && stageHost}
      <aside className={booth ? "presenter on-air" : "presenter"} data-line={line}>
        {!booth && dj}
        <div>
          <strong>
            {cue?.voice === "sasha" ? "SASHA" : "DJ MILES"} {!cue ? " · CC" : ""}
          </strong>
          <p role="status">{cue?.text ?? clip.text}</p>
        </div>
        <button onClick={() => setVisible(false)}>Skip ›</button>
      </aside>
    </>
  );
}

export const titles = ["Sound check", "Side B", "The remix", "Last spin"];
export function RoundEntry({ round }: { round: number }) {
  const voice = (["drop", "two", "three", "four"] as const)[round - 1];
  const [lit, setLit] = useState(false);
  useEffect(() => {
    let stop: (() => void) | undefined;
    const id = setTimeout(
      () => {
        setLit(true);
        stop = sting("rise");
      },
      round === 1 ? 1540 : 330,
    );
    return () => {
      clearTimeout(id);
      stop?.();
    };
  }, [round]);
  return (
    <div className={"entry studio r" + round + (lit ? " lit" : "")}>
      <div className="wall">
        <strong>Round 0{round}</strong>
        <h1>{lit ? titles[round - 1] : round === 1 ? "Beat… the…" : "Up next"}</h1>
      </div>
      {voice && <Presenter line={voice} />}
    </div>
  );
}

export function useRemote() {
  useEffect(() => {
    function move(e: KeyboardEvent) {
      const modal = document.querySelector("aside[data-settings]");
      if (e.key === "Enter" && modal && !modal.contains(document.activeElement)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        modal.querySelector("button")?.focus();
        return;
      }
      if (
        e.key === "Enter" &&
        document.activeElement === document.body &&
        !document.querySelector("[data-host-primary=true]")
      ) {
        document.querySelector<HTMLButtonElement>(".presenter button")?.click();
      }
      if (modal && e.key === "Escape") {
        modal.querySelector("button")?.click();
        return;
      }
      if (e.key === "Enter" && e.repeat) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (!["ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp"].includes(e.key)) return;
      if (e.target instanceof HTMLInputElement && ["ArrowLeft", "ArrowRight"].includes(e.key))
        return;
      const items = Array.from(
        (modal ?? document).querySelectorAll<HTMLElement>(
          'button:enabled,a[href],input:enabled,[tabindex="0"]',
        ),
      ).filter((el) => el.getClientRects().length && el.offsetWidth && el.offsetHeight);
      if (!items.length) return;
      const current = document.activeElement as HTMLElement;
      const index = items.indexOf(current);
      const horizontal = ["ArrowLeft", "ArrowRight"].includes(e.key);
      const sign = ["ArrowLeft", "ArrowUp"].includes(e.key) ? -1 : 1;
      const center = (el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2];
      };
      const [x, y] = center(current);
      const cost = (el: HTMLElement) => {
        const [a, b] = center(el);
        const [along, across] = horizontal ? [a - x, b - y] : [b - y, a - x];
        return along * sign > 4 ? Math.abs(along) + Math.abs(across) * 3 : Infinity;
      };
      const nearest = items.filter((el) => isFinite(cost(el))).sort((a, b) => cost(a) - cost(b))[0];
      const target =
        index < 0
          ? (items.find((el) => el.dataset.hostPrimary) ??
            items.find((el) => el.closest(".presenter")) ??
            items[0])
          : (nearest ?? items[(index + sign + items.length) % items.length]);
      e.preventDefault();
      target.focus();
      target.scrollIntoView({ block: "nearest" });
    }
    window.addEventListener("keydown", move, true);
    return () => window.removeEventListener("keydown", move, true);
  }, []);
}

export function useStandings(
  phase: string | undefined,
  players: { id: string; score: number; is_audience: boolean }[],
) {
  const last = useRef<Record<string, number>>({});
  const [previous, setPrevious] = useState<Record<string, number>>({});
  const entering = useRef(false);
  useEffect(() => {
    if (phase !== "leaderboard") {
      entering.current = false;
      return;
    }
    const sorted = players.filter((p) => !p.is_audience).sort((a, b) => b.score - a.score);
    if (!sorted.length) return;
    if (!entering.current) {
      setPrevious(last.current);
      entering.current = true;
    }
    last.current = Object.fromEntries(sorted.map((p, i) => [p.id, i + 1]));
  }, [phase, players]);
  return previous;
}

// Measure the recording independently so a blocked CORS read never silences playback.
export function RecordMeter({
  audio,
  guest = false,
}: {
  audio: HTMLAudioElement;
  guest?: boolean;
}) {
  const [frame, set] = useState(0);
  const light = useRef<HTMLElement | null>(null);
  useEffect(() => {
    let live = true,
      raf = 0;
    const src = audio.currentSrc || audio.src;
    void decodeAudioClip(src)
      .then((buffer) => {
        if (!live) return;
        const data = buffer.getChannelData(0);

        function tick() {
          if (!live || audio.paused || audio.ended || (audio.currentSrc || audio.src) !== src) {
            set(0);
            return;
          }
          const start = Math.floor(audio.currentTime * buffer.sampleRate);
          const { pose, rms } = speechShape(data, start, buffer.sampleRate);
          const stage = light.current?.closest<HTMLElement>(".studio,.transmission");
          if (stage) {
            stage.style.setProperty("--mic", String(Math.min(0.56, rms * 3)));
          }
          set(pose);
          raf = requestAnimationFrame(tick);
        }
        tick();
      })
      .catch(() => set(0));
    const stage = light.current?.closest<HTMLElement>(".studio,.transmission");
    return () => {
      stage?.style.removeProperty("--mic");
      live = false;
      cancelAnimationFrame(raf);
    };
  }, [audio]);
  return (
    <span
      ref={light}
      aria-hidden
      className={guest ? "miles guest-vinyl" : "miles"}
      data-mouth={frame}
    >
      <div style={{ backgroundPosition: (frame % 3) * 50 + "% " + (frame > 2 ? 100 : 0) + "%" }} />
      <i />
    </span>
  );
}
