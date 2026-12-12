import { getCountdownVoiceUrl } from "@/lib/elf-voice";
import { decodeAudioClip, playDecodedClip } from "@/lib/sound-engine";

export const COUNTDOWN_DIGITS = [3, 2, 1] as const;
type Digit = (typeof COUNTDOWN_DIGITS)[number];
const LINES = { 3: "Three!", 2: "Two!", 1: "One!" } as const;
const clips = new Map<Digit, { buffer: AudioBuffer; offset: number }>();
let loading: Promise<void> | undefined;

export function preloadCountdownVoice(room: { roomId?: string; hostSessionId?: string } = {}) {
  if (clips.size === COUNTDOWN_DIGITS.length) return Promise.resolve();
  loading ??= Promise.allSettled(
    COUNTDOWN_DIGITS.filter((digit) => !clips.has(digit)).map(async (digit) => {
      const url = await getCountdownVoiceUrl(LINES[digit], room);
      if (!url) return;
      const buffer = await decodeAudioClip(url);
      // Strip leading encoder silence so speech lands on the visual beat.
      const samples = buffer.getChannelData(0);
      const firstSound = samples.findIndex((sample) => Math.abs(sample) >= 0.015);
      if (firstSound < 0) return;
      const offset = Math.max(0, firstSound / buffer.sampleRate - 0.015);
      clips.set(digit, { buffer, offset });
    }),
  ).then(() => {
    loading = undefined;
  });
  return loading;
}

export async function prepareCountdownVoice(room?: { roomId: string; hostSessionId: string }) {
  let timeout: number | undefined;
  try {
    await Promise.race([
      preloadCountdownVoice(room),
      new Promise<void>((resolve) => {
        timeout = window.setTimeout(resolve, 3000);
      }),
    ]);
  } finally {
    window.clearTimeout(timeout);
  }
}

export function playCountdownVoice(digit: Digit, maxDuration: number) {
  const clip = clips.get(digit);
  if (clip) return playDecodedClip(clip.buffer, clip.offset, maxDuration);
}
