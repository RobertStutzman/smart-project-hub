import { describe, expect, it } from "vitest";
import {
  applyPlayerToStandings,
  estimateServerClockOffset,
  questionReadSecondsLeft,
} from "./player-sync";

describe("player clock sync", () => {
  it("corrects both fast and slow clocks by comparing at the request midpoint", () => {
    expect(estimateServerClockOffset(10_000, 10_100, 5_050)).toBe(-5_000);
    expect(estimateServerClockOffset(5_000, 5_100, 10_050)).toBe(5_000);
  });

  it("ignores stalled requests, invalid timestamps, or backwards clock jumps", () => {
    expect(estimateServerClockOffset(10_000, 13_000, 5_050)).toBeNull();
    expect(estimateServerClockOffset(10_000, 9_900, 5_050)).toBeNull();
    expect(estimateServerClockOffset(10_000, 10_100, NaN)).toBeNull();
  });
});

describe("live player standings", () => {
  const players = [
    { id: "a", score: 10 },
    { id: "b", score: 20 },
  ];

  it("reorders a scoring player without duplicating or mutating the original", () => {
    expect(
      applyPlayerToStandings(players, { id: "a", score: 25, is_audience: false }).map((p) => p.id),
    ).toEqual(["b", "a"]);
    expect(players.map((p) => p.score)).toEqual([10, 20]);
  });

  it("removes spectators and re-adds them when they return to play", () => {
    const watching = applyPlayerToStandings(players, { id: "a", score: 10, is_audience: true });
    expect(watching.map((p) => p.id)).toEqual(["b"]);
    expect(
      applyPlayerToStandings(watching, { id: "a", score: 10, is_audience: false }).map((p) => p.id),
    ).toEqual(["a", "b"]);
  });
});

it("keeps answer tiles disabled during the whole wildcard intro", () => {
  expect(questionReadSecondsLeft(23_000, 10_000)).toBe(13);
  expect(questionReadSecondsLeft(23_000, 22_500)).toBe(0.5);
  expect(questionReadSecondsLeft(23_000, 23_000)).toBe(0);
  expect(questionReadSecondsLeft(NaN, 10_000)).toBe(0);
});
