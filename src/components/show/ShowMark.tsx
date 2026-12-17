export function ShowMark() {
  return (
    <span className="show-mark" aria-label="Beat the Drop">
      <svg viewBox="0 0 44 40" aria-hidden="true">
        {[9, 21, 36, 20, 30, 14, 7].map((height, i) => (
          <rect key={i} x={i * 6 + 1} y={(40 - height) / 2} width="4" height={height} rx="2" />
        ))}
      </svg>
      <span>
        BEAT <small>THE</small> <b>DROP</b>
      </span>
    </span>
  );
}
