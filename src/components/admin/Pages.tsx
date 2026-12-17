export function Pages({
  count,
  page,
  go,
}: {
  count: number;
  page: number;
  go: (p: number) => void;
}) {
  const last = Math.max(0, Math.ceil(count / 40) - 1),
    p = Math.min(page, last);
  return (
    <div className="my-3 flex flex-wrap items-center gap-3 text-sm">
      <span aria-live="polite">
        {count
          ? p * 40 + 1 + "–" + Math.min(count, p * 40 + 40) + " of " + count.toLocaleString()
          : "No matches"}
      </span>
      {last > 0 && (
        <>
          <button
            className="rounded-full border px-4 py-3 disabled:opacity-30"
            disabled={!p}
            onClick={() => go(p - 1)}
          >
            Previous
          </button>
          <button
            className="rounded-full border px-4 py-3 disabled:opacity-30"
            disabled={p === last}
            onClick={() => go(p + 1)}
          >
            Next
          </button>
        </>
      )}
    </div>
  );
}
export function batch<T>(rows: T[], page: number) {
  const offset = Math.min(page, Math.max(0, Math.ceil(rows.length / 40) - 1)) * 40;
  return rows.slice(offset, offset + 40);
}
