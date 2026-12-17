import { createContext, useContext, useEffect, useState } from "react";
import { duckAmbience, unduckAmbience } from "@/lib/ambience-engine";
import { duckMusic, isMuted } from "@/lib/sound-engine";
import type { BoothLine } from "@/lib/show-lines";
import { rotate } from "@/lib/miles";
const history = new Map<string, string[]>();

export const Library = createContext<BoothLine[]>([]);

function choose(lines: BoothLine[], moment: string, short: boolean, maxMs: number) {
  const pool = lines.filter(
    (c) =>
      c.voice === "standard" &&
      c.moment === moment &&
      (c.ms ? !maxMs || c.ms + 60 < maxMs : !short || c.text.length <= 36),
  );
  const fresh = pool.filter((c) => c.ms);
  const past = history.get(moment) ?? [];
  history.set(moment, past);
  return rotate(fresh.length && Math.random() < 0.78 ? fresh : pool, past);
}
// Use only recordings returned to this host. Never ask a speech provider to fill a gap.
export function useRecording(moment: string, enabled = true, short = false, delay = 0, maxMs = 0) {
  const lines = useContext(Library);
  const [cue, setCue] = useState<BoothLine>();
  const [audio, setAudio] = useState<HTMLAudioElement>();
  useEffect(() => {
    setCue(undefined);
    setAudio(undefined);
    if (!enabled || !lines.length || isMuted()) return;
    let live = true,
      owned = false;
    const media = new Audio();
    const release = () => {
      if (owned) {
        owned = false;
        duckMusic(false);
        unduckAmbience();
      }
    };
    const cutoff = performance.now() + delay + maxMs;
    const timer = window.setTimeout(() => {
      const selected = choose(lines, moment, short, maxMs);
      if (!selected || !live || isMuted()) return;
      media.onplaying = () => {
        if (!live || isMuted()) {
          media.pause();
          return;
        }
        owned = true;
        duckMusic(true);
        duckAmbience(0.24);
        setCue(selected);
        setAudio(media);
      };
      media.onended = media.onerror = () => {
        release();
        if (live) setAudio(undefined);
      };
      const start = () => {
        if (live && !isMuted()) void media.play().catch(release);
      };
      if (maxMs > 0) {
        media.preload = "auto";
        media.oncanplay = () => {
          media.oncanplay = null;
          if (media.duration * 1000 + performance.now() < cutoff) start();
        };
      }
      media.src = selected.url;
      if (!maxMs) start();
    }, delay);
    return () => {
      live = false;
      window.clearTimeout(timer);
      media.oncanplay = media.onplaying = media.onerror = media.onended = null;
      media.pause();
      release();
    };
  }, [moment, lines, enabled, short, delay, maxMs]);
  return { audio, cue };
}
