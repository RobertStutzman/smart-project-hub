import { it, expect } from "vitest";
import { boothCall, photoFinish, sideCall } from "./after-hours";
const a = { nickname: "Nina", score: 700, current_round_score: 400, current_answer: 0 };
const b = { nickname: "Alex", score: 600, current_round_score: -200, current_answer: 1 };
it("calls a real lead change and margin without changing the table", () => {
  const rows = [b, a];
  expect(photoFinish(rows)).toContain("Nina steals it by 100");
  expect(rows[0]).toBe(b);
});
it("withholds sole winner on ties", () =>
  expect(photoFinish([a, { ...b, score: 700 }])).toContain("Dead heat"));
it("ignores spectators and calls a solo solve", () =>
  expect(boothCall([a, b, { ...b, current_answer: 0, is_audience: true }], 0, 2)).toContain(
    "Nina knew",
  ));
it("distinguishes a sweep from a split", () =>
  expect(sideCall("hot_take", "", 2, 4)).toContain("perfect split"));
import { encoreLine } from "./after-hours";
it("gives different punchlines for different setups", () => {
  expect(
    sideCall("finish_sentence", "Joe", 3, 4, "The real reason aliens haven't visited is ____."),
  ).toContain("NASA");
  expect(
    sideCall("finish_sentence", "Joe", 3, 4, "____ is the worst thing to hear from your dentist."),
  ).toContain("floss");
  expect(encoreLine("Bob", 40, 1, 1)).toContain("40");
  expect(encoreLine("Bob", 0, 1, 1)).toContain("Shared");
});
