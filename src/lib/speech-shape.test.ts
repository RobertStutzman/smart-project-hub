import { it, expect } from "vitest";
import { speechShape } from "./speech-shape";
it("closes during silence and distinguishes rounded speech from sibilants at equal volume", () => {
  for (const rate of [44100, 48000]) {
    const pose = (hz: number) =>
      speechShape(
        Float32Array.from(
          { length: 2200 },
          (_, i) => 0.2 * Math.sin((i * 2 * Math.PI * hz) / rate),
        ),
        0,
        rate,
      ).pose;
    expect([0, 310, 900, 3300].map(pose)).toEqual([0, 3, 2, 4]);
  }
});
