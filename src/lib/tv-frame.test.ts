import { it, expect } from "vitest";
import { tvFrame } from "./tv-frame";
for (const [w, h] of [
  [640, 360],
  [854, 480],
  [960, 540],
  [1024, 768],
  [1280, 720],
  [1366, 615],
  [1920, 1080],
  [1920, 841],
  [2560, 1080],
  [3840, 2160],
]) {
  it("contains all four edges at " + w + " by " + h, () => {
    for (const margin of [0, 2, 5, 8]) {
      const { scale, x, y } = tvFrame(w, h, margin);
      expect(x + 0.001).toBeGreaterThanOrEqual((w * margin) / 100);
      expect(y + 0.001).toBeGreaterThanOrEqual((h * margin) / 100);
      expect(x + 1600 * scale).toBeCloseTo(w - x);
      expect(y + 900 * scale).toBeCloseTo(h - y);
    }
  });
}
