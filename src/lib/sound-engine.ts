import {dropGag} from "./drop-gag";
// Web Audio synth-based sound engine — plus uploaded clip overrides per event.

import { emitDebug } from "@/lib/debug-bus";

export type Sfx =
  | "tap"
  | "whoosh"
  | "ignition"
  | "correct"
  | "wrong"
  | "drop"
  | "tick"
  | "tickHeavy"
  | "airhorn"
  | "crickets"
  | "boo"
  | "sadTrombone"
  | "shutterClose"
  | "shutterOpen";

export type GameEvent =
  | "lobby_music"
  | "round_intro"
  | "correct"
  | "wrong"
  | "reveal"
  | "leaderboard"
  | "final"
  | "victory";

let ctx: AudioContext | null = null;
let muted = false;

// Track music that was requested but couldn't start (autoplay blocked, etc).
// Replayed by retryBlockedMusic() after a user gesture.
let pendingMusicMode: "lobby" | "tense" | null = null;
let pendingMusicTempo = 480;

function ac(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const Ctor =
      (window.AudioContext as typeof AudioContext | undefined) ??
      ((window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext as
        | typeof AudioContext
        | undefined);
    if (!Ctor) return null;
    ctx = new Ctor();
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

export function setMuted(v: boolean) {
  muted = v;
  if (v) {
    stopMusic(true);
    stopCreditsMusic(0);
    stopWagerBed(0);
    stopBootMusic(0);
  }
  // Mirror mute into ambience layer (lazy import to avoid cycle in SSR).
  if (typeof window !== "undefined") {
    void import("./ambience-engine").then((m) => m.setAmbienceMuted(v));
  }
}

export function isMuted() {
  return muted;
}

/**
 * Synchronously create (if needed) and resume the AudioContext.
 * Must be called from inside a user gesture handler to actually unlock playback.
 */
export function resumeAudioContext(): boolean {
  if (typeof window === "undefined") return false;
  if (!ctx) {
    const Ctor =
      (window.AudioContext as typeof AudioContext | undefined) ??
      ((window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext as
        | typeof AudioContext
        | undefined);
    if (!Ctor) return false;
    ctx = new Ctor();
  }
  if (ctx.state === "suspended") {
    void ctx.resume();
  }
  return ctx.state === "running";
}

/**
 * Retry music playback that was previously blocked by autoplay.
 * Call from a user-gesture handler. No-op if nothing is pending or already playing.
 */
export function retryBlockedMusic(): void {
  if (typeof window === "undefined" || muted) return;
  if (!pendingMusicMode) return;
  // If a loop is already running, clear the pending flag.
  if (loopAudio && !loopAudio.paused) {
    pendingMusicMode = null;
    return;
  }
  const mode = pendingMusicMode;
  const tempo = pendingMusicTempo;
  pendingMusicMode = null;
  startMusic(mode, tempo);
}

// Transient gain multiplier applied to tone/sweep/noise. Set by play(sfx, scale)
// so audience-triggered synth SFX can sit under music/announcer without
// changing every existing call site.
let synthVolumeScale = 1;

function tone(
  freq: number,
  duration: number,
  type: OscillatorType = "sine",
  gain = 0.2,
  startAt = 0,
) {
  const a = ac();
  if (!a || muted) return;
  const t0 = a.currentTime + startAt;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0001, gain * synthVolumeScale), t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(g).connect(a.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.05);
}

function sweep(
  from: number,
  to: number,
  duration: number,
  type: OscillatorType = "sawtooth",
  gain = 0.2,
) {
  const a = ac();
  if (!a || muted) return;
  const t0 = a.currentTime;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t0);
  osc.frequency.exponentialRampToValueAtTime(Math.max(to, 1), t0 + duration);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0001, gain * synthVolumeScale), t0 + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(g).connect(a.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.05);
}

function noise(duration: number, gain = 0.15) {
  const a = ac();
  if (!a || muted) return;
  const t0 = a.currentTime;
  const buf = a.createBuffer(1, a.sampleRate * duration, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = a.createBufferSource();
  const g = a.createGain();
  src.buffer = buf;
  g.gain.setValueAtTime(Math.max(0.0001, gain * synthVolumeScale), t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  src.connect(g).connect(a.destination);
  src.start(t0);
}

export function play(sfx: Sfx, volumeScale = 1) {
  const prevScale = synthVolumeScale;
  synthVolumeScale = Math.max(0, volumeScale);
  try {
    playInner(sfx);
  } finally {
    synthVolumeScale = prevScale;
  }
}

function playInner(sfx: Sfx) {
  switch (sfx) {
    case "tap":
      tone(440, 0.05, "square", 0.05);
      break;
    case "whoosh":
      sweep(120, 1200, 0.28, "sawtooth", 0.07);
      break;
    case "ignition": {
      // Arena-style "press to start" stinger: bright riser + transient click
      // + sub-bass impact + shimmer tail. ~700ms total.
      sweep(600, 3200, 0.28, "sine", 0.18);
      window.setTimeout(() => noise(0.06, 0.22), 240);
      window.setTimeout(() => {
        sweep(90, 38, 0.45, "sine", 0.55);
        sweep(140, 60, 0.4, "triangle", 0.28);
      }, 260);
      window.setTimeout(() => sweep(1800, 900, 0.22, "triangle", 0.12), 320);
      break;
    }
    case "correct":
      tone(660, 0.1, "triangle", 0.22);
      tone(880, 0.18, "triangle", 0.22, 0.08);
      break;
    case "wrong":
      // Quieter than correct/drop so it sits beneath the music bed
      sweep(200, 60, 0.4, "square", 0.09);
      break;
    case "drop":
      // Cinematic sub-thump fallback (used until premium ElevenLabs bank
      // loads). Deep, short, no cheesy sawtooth "bing".
      sweep(95, 45, 0.22, "sine", 0.32);
      sweep(55, 32, 0.28, "sine", 0.2);
      break;
    case "tick": {
      if (!playTickClip("tick", 0.7)) {
        // Fallback: warm wooden tock synth.
        sweep(520, 360, 0.06, "triangle", 0.12);
        sweep(1800, 900, 0.018, "sine", 0.05);
      }
      break;
    }
    case "tickHeavy": {
      if (!playTickClip("tickHeavy", 0.95)) {
        // Fallback: heavy thump synth.
        sweep(420, 280, 0.08, "triangle", 0.16);
        sweep(110, 55, 0.18, "sine", 0.32);
      }
      break;
    }
    case "airhorn":
      tone(180, 0.5, "sawtooth", 0.3);
      tone(220, 0.5, "sawtooth", 0.25, 0.02);
      break;
    case "crickets":
      for (let i = 0; i < 6; i++) tone(4200, 0.04, "square", 0.08, i * 0.12);
      break;
    case "boo":
      noise(0.6, 0.18);
      sweep(220, 110, 0.6, "sawtooth", 0.18);
      break;
    case "sadTrombone": {
      const notes: Array<[number, number]> = [
        [311, 0.18],
        [277, 0.18],
        [247, 0.18],
        [196, 0.55],
      ];
      let t = 0;
      for (const [f, d] of notes) {
        sweep(f * 1.05, f * 0.92, d, "sawtooth", 0.22);
        t += d * 0.9;
        tone(f * 0.5, d * 0.8, "triangle", 0.08, t);
      }
      break;
    }
    case "shutterClose": {
      // Low sub-bass thump + filtered noise burst as the bands slam shut.
      sweep(180, 38, 0.45, "sine", 0.55);
      sweep(90, 22, 0.55, "triangle", 0.4);
      noise(0.35, 0.18);
      break;
    }
    case "shutterOpen": {
      // Bright metallic "shink" + soft noise sigh as bands retract.
      sweep(3200, 1100, 0.18, "triangle", 0.18);
      sweep(1800, 600, 0.22, "sine", 0.14);
      noise(0.25, 0.08);
      break;
    }
  }
}

// ─── Custom clip system ─────────────────────────────────────────────

type CustomClip = { url: string; volume: number; loop: boolean };

function canUseAudioUrl(url: string | null | undefined): url is string {
  return !!url;
}

// Built-in default clips (CDN-hosted). Used when no admin-assigned clip
// exists for the slot. Keeps lobby/final feeling polished out of the box.
import lobbyTrivia from "@/assets/audio/music/lobby_trivia.mp3.asset.json";
import questionThink from "@/assets/audio/music/question_think.mp3.asset.json";
import finalSting from "@/assets/audio/final/final_sting.mp3.asset.json";
import finalWagerBed from "@/assets/audio/final/final_wager_bed.mp3.asset.json";
import creditsOutro from "@/assets/audio/music/credits_outro.mp3.asset.json";
import bootSting from "@/assets/audio/music/boot_sting.mp3.asset.json";
import bootStationId from "@/assets/audio/voice/boot_station_id.mp3.asset.json";
import tickClip from "@/assets/audio/tick.mp3.asset.json";
import tickHeavyClip from "@/assets/audio/tick-heavy.mp3.asset.json";

// Pooled tick playback — fires once per second under the timer, so reuse a
// single HTMLAudioElement per variant to avoid GC churn and decode lag.
const TICK_CLIP_URLS: Record<"tick" | "tickHeavy", string> = {
  tick: tickClip.url,
  tickHeavy: tickHeavyClip.url,
};
const tickPool: Partial<Record<"tick" | "tickHeavy", HTMLAudioElement>> = {};
function playTickClip(kind: "tick" | "tickHeavy", baseVolume: number): boolean {
  if (typeof window === "undefined") return false;
  if (!canUseAudioUrl(TICK_CLIP_URLS[kind])) return false;
  try {
    let a = tickPool[kind];
    if (!a) {
      a = new Audio(TICK_CLIP_URLS[kind]);
      a.preload = "auto";
      tickPool[kind] = a;
    }
    a.volume = Math.max(0, Math.min(1, baseVolume * synthVolumeScale));
    try {
      a.currentTime = 0;
    } catch {
      /* ignore */
    }
    const p = a.play();
    if (p && typeof p.catch === "function") p.catch(() => {});
    return true;
  } catch {
    return false;
  }
}

const DEFAULT_EVENT_CLIPS: Partial<Record<GameEvent, CustomClip>> = {
  lobby_music: { url: lobbyTrivia.url, volume: 0.22, loop: true },
  final: { url: finalSting.url, volume: 0.95, loop: false },
};
// Final-round underscore bed (separate from the one-shot "final" sting).
export const FINAL_WAGER_BED_URL: string = finalWagerBed.url;
export const CREDITS_OUTRO_URL: string = creditsOutro.url;

// ─── Boot intro: one-shot music sting + voiced station ID ──────────
let bootMusicAudio: HTMLAudioElement | null = null;
let bootMusicBaseVol = 0.78;
let bootVoiceAudio: HTMLAudioElement | null = null;

/** Start the boot intro music sting (one-shot, ~9s) with a short fade-in. */
export function playBootMusic(volume = 0.78) {
  if (muted || typeof window === "undefined") return;
  if (!canUseAudioUrl(bootSting.url)) return;
  stopBootMusic(0);
  stopOtherMusic("boot", 400);
  try {
    bootMusicAudio = new Audio(bootSting.url);
    bootMusicAudio.loop = false;
    const base = Math.max(0, Math.min(1, volume));
    bootMusicBaseVol = base;
    bootMusicAudio.volume = 0;
    bootMusicAudio.play().catch(() => {});
    // 300ms linear fade-in so the sting doesn't clip in.
    const a = bootMusicAudio;
    const steps = 12;
    let i = 0;
    const id = window.setInterval(() => {
      i++;
      if (!a || a !== bootMusicAudio) {
        window.clearInterval(id);
        return;
      }
      a.volume = Math.min(base, base * (i / steps));
      if (i >= steps) window.clearInterval(id);
    }, 25);
  } catch {
    /* noop */
  }
}

/** Fade out + stop the boot intro music. */
export function stopBootMusic(fadeMs = 600) {
  const a = bootMusicAudio;
  bootMusicAudio = null;
  if (!a) return;
  if (fadeMs <= 0) {
    try {
      a.pause();
      a.currentTime = 0;
    } catch {
      /* noop */
    }
    return;
  }
  const startVol = a.volume;
  const steps = 14;
  let i = 0;
  const id = window.setInterval(
    () => {
      i++;
      a.volume = Math.max(0, startVol * (1 - i / steps));
      if (i >= steps) {
        window.clearInterval(id);
        try {
          a.pause();
          a.currentTime = 0;
        } catch {
          /* noop */
        }
      }
    },
    Math.max(20, fadeMs / steps),
  );
}
/** Play the voiced station ID over the boot music, auto-ducking the bed. */
export function playBootStationId(volume = 0.95) {
  if (muted || typeof window === "undefined") return;
  if (!canUseAudioUrl(bootStationId.url)) return;
  try {
    if (bootVoiceAudio) {
      bootVoiceAudio.pause();
    }
    bootVoiceAudio = new Audio(bootStationId.url);
    bootVoiceAudio.volume = Math.max(0, Math.min(1, volume));
    // Duck the music bed under the voice.
    if (bootMusicAudio) {
      bootMusicAudio.volume = bootMusicBaseVol * 0.38;
    }
    const restore = () => {
      if (bootMusicAudio) bootMusicAudio.volume = bootMusicBaseVol;
      bootVoiceAudio = null;
    };
    bootVoiceAudio.addEventListener("ended", restore, { once: true });
    bootVoiceAudio.addEventListener("error", restore, { once: true });
    bootVoiceAudio.play().catch(restore);
  } catch {
    /* noop */
  }
}

let creditsAudio: HTMLAudioElement | null = null;
let creditsBaseVol: number | null = null;
export function playCreditsMusic(volume = 0.32) {
  if (muted || typeof window === "undefined") return;
  if (!canUseAudioUrl(creditsOutro.url)) return;
  const base = Math.max(0, Math.min(1, volume));
  // If the same track is already playing, just adjust volume — avoids
  // a stop+restart "blip" when recap hands off to credits.
  if (
    creditsAudio &&
    !creditsAudio.paused &&
    creditsAudio.src.endsWith(creditsOutro.url.split("/").pop() || "")
  ) {
    creditsBaseVol = base;
    creditsAudio.volume = duckActive ? base * 0.35 : base;
    stopOtherMusic("credits", 450);
    return;
  }
  stopCreditsMusic(0);
  stopOtherMusic("credits", 450);
  try {
    creditsAudio = new Audio(creditsOutro.url);
    creditsAudio.loop = true;
    creditsBaseVol = base;
    creditsAudio.volume = duckActive ? base * 0.35 : base;
    creditsAudio.play().catch(() => {});
  } catch {
    /* noop */
  }
}
export function stopCreditsMusic(fadeMs = 800) {
  const a = creditsAudio;
  creditsAudio = null;
  if (!a) return;
  if (fadeMs <= 0) {
    try {
      a.pause();
      a.currentTime = 0;
    } catch {
      /* noop */
    }
    return;
  }
  const startVol = a.volume;
  const steps = 16;
  let i = 0;
  const id = window.setInterval(
    () => {
      i++;
      a.volume = Math.max(0, startVol * (1 - i / steps));
      if (i >= steps) {
        window.clearInterval(id);
        try {
          a.pause();
          a.currentTime = 0;
        } catch {
          /* noop */
        }
      }
    },
    Math.max(20, fadeMs / steps),
  );
}

let wagerBedAudio: HTMLAudioElement | null = null;
let wagerBaseVol: number | null = null;
export function playWagerBed(volume = 0.35) {
  if (muted || typeof window === "undefined") return;
  if (!canUseAudioUrl(finalWagerBed.url)) return;
  stopWagerBed();
  stopOtherMusic("wager", 450);
  try {
    wagerBedAudio = new Audio(finalWagerBed.url);
    wagerBedAudio.loop = true;
    const base = Math.max(0, Math.min(1, volume));
    wagerBaseVol = base;
    wagerBedAudio.volume = duckActive ? base * 0.35 : base;
    wagerBedAudio.play().catch(() => {});
  } catch {
    /* noop */
  }
}
export function stopWagerBed(fadeMs = 600) {
  const a = wagerBedAudio;
  wagerBedAudio = null;
  if (!a) return;
  if (fadeMs <= 0) {
    a.pause();
    return;
  }
  const startVol = a.volume;
  const steps = 12;
  let i = 0;
  const id = window.setInterval(
    () => {
      i++;
      a.volume = Math.max(0, startVol * (1 - i / steps));
      if (i >= steps) {
        window.clearInterval(id);
        try {
          a.pause();
          a.currentTime = 0;
        } catch {
          /* noop */
        }
      }
    },
    Math.max(20, fadeMs / steps),
  );
}

const eventClips: Partial<Record<GameEvent, CustomClip>> = { ...DEFAULT_EVENT_CLIPS };
let loopAudio: HTMLAudioElement | null = null;
let currentLoopMode: "lobby" | "tense" | null = null;
let synthLoopTimer: number | null = null;
const stingPool = new Map<string, HTMLAudioElement>();

// ─── Question "think music" bed ────────────────────────────────────
// A driving loop that plays UNDER the heartbeat during the question phase.
// ElevenLabs voiceover ducks this by 40% (volume * 0.6); the final-3s fade
// brings it to silence so only the heartbeat remains for max tension.
let questionBedAudio: HTMLAudioElement | null = null;
let questionBedBaseVol = 0.22;
let questionBedFadeTimer: number | null = null;

export function startQuestionBed(volume = 0.22) {
  if (muted || typeof window === "undefined") return;
  if (!canUseAudioUrl(questionThink.url)) return;
  // If already playing, just re-assert volume (handles intensity nudges).
  if (questionBedAudio && !questionBedAudio.paused) {
    questionBedBaseVol = volume;
    if (questionBedFadeTimer === null) {
      questionBedAudio.volume = duckActive ? volume * 0.6 : volume;
    }
    return;
  }
  stopQuestionBed(0);
  try {
    questionBedAudio = new Audio(questionThink.url);
    questionBedAudio.loop = true;
    questionBedBaseVol = volume;
    questionBedAudio.volume = duckActive ? volume * 0.6 : volume;
    questionBedAudio.play().catch(() => {});
  } catch {
    /* noop */
  }
}

export function stopQuestionBed(fadeMs = 250) {
  if (questionBedFadeTimer !== null) {
    window.clearInterval(questionBedFadeTimer);
    questionBedFadeTimer = null;
  }
  const a = questionBedAudio;
  questionBedAudio = null;
  if (!a) return;
  if (fadeMs <= 0) {
    try {
      a.pause();
      a.currentTime = 0;
    } catch {
      /* noop */
    }
    return;
  }
  const startVol = a.volume;
  const steps = 10;
  let i = 0;
  const id = window.setInterval(
    () => {
      i++;
      a.volume = Math.max(0, startVol * (1 - i / steps));
      if (i >= steps) {
        window.clearInterval(id);
        try {
          a.pause();
          a.currentTime = 0;
        } catch {
          /* noop */
        }
      }
    },
    Math.max(15, fadeMs / steps),
  );
}

/**
 * Fade the question think-music bed to silence over `fadeMs` while keeping
 * the heartbeat layer untouched. Used in the final 3 seconds of the timer
 * so only the accelerating heartbeat remains before the time-up buzzer.
 */
export function fadeOutQuestionBed(fadeMs = 3000) {
  const a = questionBedAudio;
  if (!a) return;
  if (questionBedFadeTimer !== null) {
    window.clearInterval(questionBedFadeTimer);
    questionBedFadeTimer = null;
  }
  const startVol = a.volume;
  if (startVol <= 0.001) return;
  const steps = 30;
  let i = 0;
  questionBedFadeTimer = window.setInterval(
    () => {
      i++;
      if (!questionBedAudio || questionBedAudio !== a) {
        if (questionBedFadeTimer !== null) {
          window.clearInterval(questionBedFadeTimer);
          questionBedFadeTimer = null;
        }
        return;
      }
      a.volume = Math.max(0, startVol * (1 - i / steps));
      if (i >= steps) {
        if (questionBedFadeTimer !== null) {
          window.clearInterval(questionBedFadeTimer);
          questionBedFadeTimer = null;
        }
        try {
          a.pause();
          a.currentTime = 0;
        } catch {
          /* noop */
        }
        questionBedAudio = null;
      }
    },
    Math.max(20, fadeMs / steps),
  );
}

export function loadCustomEvents(events: Partial<Record<GameEvent, CustomClip>>) {
  for (const k of Object.keys(eventClips) as GameEvent[]) delete eventClips[k];
  // Re-apply defaults first so admin overrides win but missing slots fall back.
  Object.assign(eventClips, DEFAULT_EVENT_CLIPS, events);
}

let loopFadeTimer: number | null = null;
let fadingLoop: HTMLAudioElement | null = null;
function stopLoopAudio(immediate = false) {
  // Cancel any in-flight fade so we don't double-schedule.
  if (loopFadeTimer !== null) {
    window.clearInterval(loopFadeTimer);
    fadingLoop?.pause();
    fadingLoop = null;
    loopFadeTimer = null;
  }
  if (loopAudio) {
    const a = loopAudio;
    loopAudio = null;
    if (immediate || a.volume <= 0.001) {
      try {
        a.pause();
        a.currentTime = 0;
      } catch {
        /* ignore */
      }
    } else {
      const startVol = a.volume;
      const steps = 8;
      const stepMs = 180 / steps;
      let i = 0;
      fadingLoop = a;
      loopFadeTimer = window.setInterval(() => {
        i += 1;
        a.volume = Math.max(0, startVol * (1 - i / steps));
        if (i >= steps) {
          if (loopFadeTimer !== null) {
            window.clearInterval(loopFadeTimer);
            loopFadeTimer = null;
          }
          fadingLoop = null;
          try {
            a.pause();
            a.currentTime = 0;
          } catch {
            /* ignore */
          }
        }
      }, stepMs);
    }
  }
  if (synthLoopTimer !== null) {
    window.clearInterval(synthLoopTimer);
    window.clearTimeout(synthLoopTimer);
    synthLoopTimer = null;
  }
  currentLoopMode = null;
  pendingMusicMode = null;
}

/** Start lobby/tense background music. Uses uploaded clip for lobby_music if assigned. */
export function startMusic(mode: "lobby" | "tense", tempoMs = 480) {
  stopLoopAudio();
  stopOtherMusic("loop", 450);
  if (muted) return;
  currentLoopMode = mode;
  emitDebug({ type: "music.start", mode });

  if (mode === "lobby") {
    const clip = eventClips.lobby_music;
    if (clip && canUseAudioUrl(clip.url)) {
      if (typeof window === "undefined") return;
      loopAudio = new Audio(clip.url);
      loopAudio.loop = clip.loop;
      const base = Math.max(0, Math.min(1, clip.volume));
      loopAudio.volume = Math.min(base, 0.25) * (duckActive ? 0.25 : 1);
      const playPromise = loopAudio.play();
      // Remember intent so retryBlockedMusic() can resume after a gesture.
      pendingMusicMode = mode;
      pendingMusicTempo = tempoMs;
      playPromise
        .then(() => {
          pendingMusicMode = null;
        })
        .catch(() => {
          // Autoplay blocked — leave pendingMusicMode set so a later
          // user gesture can retry via retryBlockedMusic().
        });
      return;
    }
  }

  if (mode === "tense") {
    // Driving "think music" bed (real track) layered UNDER the heartbeat.
    // Heartbeat synth gain stays loud so it sits slightly above the bed.
    startQuestionBed();
    // Accelerating heartbeat: lub-dub double-thump that gets faster.
    // tempoMs is reinterpreted as the ramp window — interval scales from
    // ~900ms down to ~300ms across that window. Default 12s.
    const rampMs = Math.max(2000, tempoMs > 100 ? tempoMs * 25 : 12000);
    const fromMs = 900;
    const toMs = 300;
    const start = performance.now();
    const beat = () => {
      if (muted || currentLoopMode !== "tense") return;
      const a = ac();
      if (a) {
        // Slightly hotter than before so the heartbeat sits clearly above
        // the question_think music bed even when the bed is at full volume.
        const g = 0.7 * (duckActive ? 0.5 : 1);
        // "lub" — deeper, slightly louder
        sweep(95, 38, 0.22, "sine", g);
        // "dub" — softer second thump 140ms later
        window.setTimeout(() => {
          if (muted || currentLoopMode !== "tense") return;
          sweep(80, 34, 0.18, "sine", g * 0.65);
        }, 140);
      }
      const elapsed = performance.now() - start;
      const p = Math.min(1, elapsed / rampMs);
      // ease-in so the acceleration feels dramatic near the end
      const eased = p * p;
      const next = fromMs + (toMs - fromMs) * eased;
      synthLoopTimer = window.setTimeout(beat, next);
    };
    beat();
    return;
  }

  const lobby = [261.63, 329.63, 392, 523.25];
  let i = 0;
  const tick = () => {
    if (muted || currentLoopMode !== mode) return;
    const g = 0.04 * (duckActive ? 0.3 : 1);
    tone(lobby[i % lobby.length], 0.18, "triangle", g);
    i++;
  };
  tick();
  synthLoopTimer = window.setInterval(tick, tempoMs);
}

let duckActive = false;
/** Temporarily lower all background music (loop, credits, wager bed, question bed) under voice/TTS. */
export function duckMusic(on: boolean) {
  duckActive = on;
  if (loopAudio) {
    loopAudio.volume = on ? 0.06 : 0.22;
  }
  if (creditsAudio) {
    const base = creditsBaseVol ?? 0.32;
    creditsAudio.volume = on ? base * 0.35 : base;
  }
  if (wagerBedAudio) {
    const base = wagerBaseVol ?? 0.32;
    wagerBedAudio.volume = on ? base * 0.35 : base;
  }
  // Question think-music bed: 40% reduction under ElevenLabs voice (per spec).
  if (questionBedAudio && questionBedFadeTimer === null) {
    const base = questionBedBaseVol;
    questionBedAudio.volume = on ? base * 0.6 : base;
  }
}

export function stopMusic(immediate = false) {
  stopLoopAudio(immediate);
  stopQuestionBed(immediate ? 0 : 250);
  emitDebug({ type: "music.stop" });
}

/**
 * Hard-stop every non-ambience audio surface owned by this engine.
 * Use at room-reset boundaries (end game → new room) so credits music,
 * wager bed, loop music, pooled stings, and in-flight funny sounds can't
 * bleed into the new lobby.
 */
export function silenceAllAudio() {
  stopLoopAudio(true);
  stopQuestionBed(0);
  stopCreditsMusic(0);
  stopWagerBed(0);
  // Pooled one-shot stings (audience soundboard) — pause any still playing.
  for (const a of stingPool.values()) {
    try {
      a.pause();
      a.currentTime = 0;
    } catch {
      /* ignore */
    }
  }
  // Funny-sound pool lives in a separate module; silence via dynamic import.
  if (typeof window !== "undefined") {
    void import("./funny-sounds").then((m) => m.stopAllFunnySounds?.()).catch(() => {});
  }
}

/** Fire a one-shot event clip if uploaded; otherwise fall back to a synth SFX. */
export function playEvent(event: GameEvent) {
  if (muted) return;
  const clip = eventClips[event];
  if (clip && canUseAudioUrl(clip.url) && typeof window !== "undefined") {
    const audio = new Audio(clip.url);
    audio.volume = Math.max(0, Math.min(1, clip.volume));
    audio.play().catch(() => {});
    return () => audio.pause();
  }
  // Fallback synth tones per event
  switch (event) {
    case "round_intro":
      play("whoosh");
      break;
    case "correct":
      play("correct");
      break;
    case "wrong":
      play("wrong");
      break;
    case "reveal":
      play("whoosh");
      break;
    case "leaderboard":
      tone(523, 0.12, "triangle", 0.2);
      tone(659, 0.18, "triangle", 0.2, 0.1);
      break;
    case "final":
      sweep(180, 90, 0.8, "sawtooth", 0.28);
      break;
    case "victory":
      tone(523, 0.15, "triangle", 0.25);
      tone(659, 0.15, "triangle", 0.25, 0.12);
      tone(784, 0.3, "triangle", 0.25, 0.24);
      break;
    case "lobby_music":
      break;
  }
}

export async function decodeAudioClip(url: string): Promise<AudioBuffer> {
  const context = ac();
  if (!context) throw new Error("Audio is unavailable");
  const response = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!response.ok) throw new Error("Could not load audio clip");
  return context.decodeAudioData(await response.arrayBuffer());
}

export function playDecodedClip(buffer: AudioBuffer, offset: number, maxDuration: number) {
  if (muted || ctx?.state !== "running") return;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start(0, offset, Math.min(buffer.duration - offset, maxDuration));
  return () => source.stop();
}

/** Play an arbitrary uploaded clip by URL (used by audience soundboard). */
export function playClipUrl(url: string, volume = 1, cacheKey?: string) {
  if (muted || typeof window === "undefined") return;
  let audio: HTMLAudioElement;
  if (cacheKey && stingPool.has(cacheKey)) {
    audio = stingPool.get(cacheKey)!;
    audio.currentTime = 0;
  } else {
    audio = new Audio(url);
    if (cacheKey) stingPool.set(cacheKey, audio);
  }
  audio.volume = Math.max(0, Math.min(1, volume));
  audio.play().catch(() => {});
}

// ─── Drop SFX bank ─────────────────────────────────────────────────
// Randomized "answer tile dropped" sound — heavy thuds appear more often
// than cartoon takes for variety without leaning slapstick.

import dropThud from "@/assets/audio/drop-thud.mp3.asset.json";
import dropGlass from "@/assets/audio/drop-glass.mp3.asset.json";
import dropTrapdoor from "@/assets/audio/drop-trapdoor.mp3.asset.json";
import dropAnvil from "@/assets/audio/drop-anvil.mp3.asset.json";
import dropSplash from "@/assets/audio/drop-splash.mp3.asset.json";
import dropElectric from "@/assets/audio/drop-electric.mp3.asset.json";

type DropClip = { url: string; weight: number; volume: number };
const BUILTIN_DROP_BANK: DropClip[] = [
  { url: dropThud.url, weight: 1, volume: 0.9 },
  { url: dropGlass.url, weight: 1, volume: 0.85 },
  { url: dropTrapdoor.url, weight: 1, volume: 0.9 },
  { url: dropElectric.url, weight: 1, volume: 0.8 },
  { url: dropAnvil.url, weight: 1, volume: 0.85 },
  { url: dropSplash.url, weight: 1, volume: 0.85 },
];
// Premium ElevenLabs cinematic drops loaded at runtime; when present they
// dominate the random pool and the legacy clips are downgraded.
let PREMIUM_DROP_BANK: DropClip[] = [];
let DROP_BANK: DropClip[] = BUILTIN_DROP_BANK;

export function loadPremiumDropBank(urls: { url: string; volume?: number }[]) {
  PREMIUM_DROP_BANK = urls
    .filter((u) => canUseAudioUrl(u.url))
    .map((u) => ({ url: u.url, weight: 4, volume: u.volume ?? 0.9 }));
  DROP_BANK =
    PREMIUM_DROP_BANK.length > 0 ? [...PREMIUM_DROP_BANK, ...BUILTIN_DROP_BANK] : BUILTIN_DROP_BANK;
}
let lastDropUrl: string | null = null;

export function playRandomDrop() {
  if (muted || typeof window === "undefined") {
    play("drop");
    return;
  }
  const playableBank = DROP_BANK.filter((c) => canUseAudioUrl(c.url));
  if (playableBank.length === 0) {
    play("drop");
    return;
  }
  const pool = playableBank.filter((c) => c.url !== lastDropUrl);
  const choices = pool.length > 0 ? pool : playableBank;
  const total = choices.reduce((s, c) => s + c.weight, 0);
  let r = Math.random() * total;
  let pick = choices[0];
  for (const c of choices) {
    r -= c.weight;
    if (r <= 0) {
      pick = c;
      break;
    }
  }
  lastDropUrl = pick.url;
  try {
    const audio = new Audio(pick.url);
    audio.volume = pick.volume;
    audio.play().catch(() => play("drop"));
  } catch {
    play("drop");
  }
}

// ─── Adaptive timer-driven intensity ───────────────────────────────
// A persistent low rumble + filtered noise bed that ramps with `intensity`
// (0..1, where 1 = timer nearly out). Lives independently of the music loop
// so it works whether the tense synth loop or an uploaded bed is playing.

type IntensityNodes = {
  rumbleOsc: OscillatorNode;
  rumbleGain: GainNode;
  subOsc: OscillatorNode;
  subGain: GainNode;
  noiseFilter: BiquadFilterNode;
  noiseGain: GainNode;
};
let intensityNodes: IntensityNodes | null = null;

function ensureIntensityNodes(a: AudioContext): IntensityNodes {
  if (intensityNodes) return intensityNodes;
  const t0 = a.currentTime;

  const rumbleOsc = a.createOscillator();
  rumbleOsc.type = "sawtooth";
  rumbleOsc.frequency.setValueAtTime(48, t0);
  const rumbleGain = a.createGain();
  rumbleGain.gain.setValueAtTime(0, t0);
  rumbleOsc.connect(rumbleGain).connect(a.destination);
  rumbleOsc.start(t0);

  const subOsc = a.createOscillator();
  subOsc.type = "sine";
  subOsc.frequency.setValueAtTime(36, t0);
  const subGain = a.createGain();
  subGain.gain.setValueAtTime(0, t0);
  subOsc.connect(subGain).connect(a.destination);
  subOsc.start(t0);

  const buf = a.createBuffer(1, a.sampleRate * 2, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const noiseSrc = a.createBufferSource();
  noiseSrc.buffer = buf;
  noiseSrc.loop = true;
  const noiseFilter = a.createBiquadFilter();
  noiseFilter.type = "bandpass";
  noiseFilter.frequency.setValueAtTime(220, t0);
  noiseFilter.Q.setValueAtTime(0.7, t0);
  const noiseGain = a.createGain();
  noiseGain.gain.setValueAtTime(0, t0);
  noiseSrc.connect(noiseFilter).connect(noiseGain).connect(a.destination);
  noiseSrc.start(t0);

  intensityNodes = { rumbleOsc, rumbleGain, subOsc, subGain, noiseFilter, noiseGain };
  return intensityNodes;
}

/**
 * Adaptive music intensity is intentionally disabled — the rumble/sub/noise
 * bed it produced was reported as an "annoying hum" that swelled under
 * questions. We keep the function (and all call sites) as a no-op so the
 * engine surface area is unchanged.
 */
export function setMusicIntensity(_intensity: number) {
  return;
}

// ─── Per-player walk-on stinger (synth, ~0.4s, ducked under VO) ────
export type WalkOnVariant = "riser" | "brass" | "blip" | "scratch";
const WALK_ON_VARIANTS: WalkOnVariant[] = ["riser", "brass", "blip", "scratch"];

export function playWalkOnStinger(indexOrVariant: number | WalkOnVariant = 0) {
  if (muted) return;
  const v: WalkOnVariant =
    typeof indexOrVariant === "string"
      ? indexOrVariant
      : WALK_ON_VARIANTS[
          ((indexOrVariant % WALK_ON_VARIANTS.length) + WALK_ON_VARIANTS.length) %
            WALK_ON_VARIANTS.length
        ];
  const s = 0.7;
  switch (v) {
    case "riser":
      sweep(220, 980, 0.36, "sawtooth", 0.14 * s);
      tone(1320, 0.08, "triangle", 0.16 * s, 0.3);
      break;
    case "brass":
      tone(330, 0.18, "sawtooth", 0.22 * s);
      tone(440, 0.22, "sawtooth", 0.18 * s, 0.03);
      tone(660, 0.18, "triangle", 0.14 * s, 0.06);
      break;
    case "blip":
      tone(880, 0.06, "square", 0.16 * s);
      tone(1320, 0.07, "square", 0.14 * s, 0.07);
      tone(1760, 0.08, "square", 0.12 * s, 0.14);
      break;
    case "scratch":
      sweep(2400, 320, 0.16, "sawtooth", 0.14 * s);
      noise(0.12, 0.08 * s);
      break;
  }
}

// ─── End-game music pileup guard ─────────────────────────────────
// At stage boundaries (final wager → reveal → credits) we'd sometimes get
// 2–3 music beds layered on top of each other ("4 songs playing at once").
// `stopOtherMusic(except)` cross-fades every other bed out so only one
// concurrent music surface ever plays. Called by each music starter below.
export type MusicBed = "loop" | "credits" | "wager" | "boot";
export function stopOtherMusic(except: MusicBed, fadeMs = 450) {
  if (except !== "loop") stopLoopAudio();
  if (except !== "credits") stopCreditsMusic(fadeMs);
  if (except !== "wager") stopWagerBed(fadeMs);
  if (except !== "boot") stopBootMusic(fadeMs);
}

// Stop ALL audio when the host tab is hidden or the page is being unloaded.
// Firestick browsers in particular keep audio playing after the user backs
// out unless we silence on visibilitychange.
if (typeof window !== "undefined") {
  const hardStop = () => {
    try {
      silenceAllAudio();
    } catch {
      /* ignore */
    }
  };
  window.addEventListener("pagehide", hardStop);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") hardStop();
  });
}

export function signatureFallback(index:number){const audio=ac();if(audio&&!muted)dropGag(audio,audio.destination,index)}
