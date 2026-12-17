// Sound-driven visemes. Measure spectral brightness from the first difference
// normalized by signal energy. This follows the clip even after a seek.
export function speechShape(pcm: Float32Array, start: number, rate: number) {
  const end = Math.min(pcm.length, start + Math.round(rate * 0.038));
  let energy = 0,
    edge = 0;
  for (let j = start; j < end; j++) {
    const x = pcm[j];
    energy += x * x;
    if (j > start) edge += (x - pcm[j - 1]) ** 2;
  }
  const rms = Math.sqrt(energy / Math.max(1, end - start));
  const brightness = (Math.sqrt(edge / (energy || 1)) * rate) / (2 * Math.PI);
  const pose =
    rms < 0.009
      ? 0
      : brightness > 2150 || rms < 0.027
        ? 4
        : brightness < 580
          ? 3
          : rms > 0.117
            ? 2
            : 1;
  return { pose, rms };
}
