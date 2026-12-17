// Short per-seat motifs when private sample files aren't installed.
export function dropGag(ctx: AudioContext, output: AudioNode, seat: number, delay = 0) {
  const riffs = [
    [392, 370, 330, 196],
    [230, 850, 320],
    [740, 554, 740, 554],
    [520, 235, 115],
    [180, 65],
  ];
  const notes = riffs[seat % riffs.length];
  notes.forEach((hz, i) => {
    const o = ctx.createOscillator(),
      g = ctx.createGain(),
      start = ctx.currentTime + delay + i * 0.125;
    o.type = seat % 2 ? "triangle" : "sawtooth";
    o.frequency.setValueAtTime(hz * (1 + Math.floor(seat / 5) * 0.08), start);
    o.frequency.exponentialRampToValueAtTime(hz * (seat % 2 ? 1.4 : 0.8), start + 0.14);
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(0.065, start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, start + 0.19);
    o.connect(g);
    g.connect(output);
    o.start(start);
    o.stop(start + 0.21);
  });
}
