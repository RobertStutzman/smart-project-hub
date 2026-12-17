// Contain the entire stage. Physical TV overscan is invisible to the browser.
export function tvFrame(width: number, height: number, margin: number) {
  const scale = Math.min(width / 1600, height / 900) * (1 - (2 * margin) / 100);
  return {
    scale,
    x: (width - 1600 * scale) / 2,
    y: (height - 900 * scale) / 2,
  };
}
