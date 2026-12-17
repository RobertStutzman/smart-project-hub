import { useEffect, useRef, useState } from "react";
import { RecordMeter } from "./Director";
import type { BoothLine } from "@/lib/show-lines";
import { duckMusic } from "@/lib/sound-engine";
import { duckAmbience, unduckAmbience } from "@/lib/ambience-engine";
import { pickFresh } from "@/lib/no-repeat";

const names = { standard: "Miles", adult: "Miles 18+", sasha: "Sasha 18+" };
export function SoundCheck({ lines }: { lines: BoothLine[] }) {
  const active = useRef<HTMLAudioElement | null>(null);
  const [take, setTake] = useState<{ audio: HTMLAudioElement; line: BoothLine }>();
  const [status, note] = useState("Preview a recorded line");
  useEffect(
    () => () => {
      if (active.current) {
        active.current.pause();
        active.current = null;
        duckMusic(false);
        unduckAmbience();
      }
    },
    [],
  );
  function preview(voice: BoothLine["voice"]) {
    const options = lines.filter((c) => c.voice === voice && c.moment === "intro_hype");
    if (!options.length) return;
    const label = pickFresh(
      "preview-" + voice,
      options.map((c) => c.text),
    );
    const line = options.find((c) => c.text === label)!;
    active.current?.pause();
    const audio = new Audio(line.url);
    active.current = audio;
    setTake(undefined);
    note("Cueing " + names[voice] + "…");
    const finish = (message: string) => {
      if (active.current !== audio) return;
      active.current = null;
      setTake(undefined);
      note(message);
      duckMusic(false);
      unduckAmbience();
    };
    audio.onplaying = () => {
      if (active.current !== audio) {
        audio.pause();
        return;
      }
      duckMusic(true);
      duckAmbience(0.2);
      setTake({ audio, line });
    };
    audio.onended = () => finish("Played · " + names[voice]);
    audio.onerror = () => finish("Recording unavailable");
    void audio.play().catch(() => finish("Couldn’t play. Try again."));
  }
  return (
    <div className="audition">
      <div>
        {(Object.keys(names) as BoothLine["voice"][]).map((v) =>
          lines.some((c) => c.voice === v && c.moment === "intro_hype") ? (
            <button key={v} onClick={() => preview(v)}>
              ▶ {names[v]}
            </button>
          ) : null,
        )}
      </div>
      <div role="status">
        {take ? (
          <>
            <RecordMeter audio={take.audio} guest={take.line.voice === "sasha"} />
            {take.line.text}
          </>
        ) : (
          status
        )}
      </div>
    </div>
  );
}
