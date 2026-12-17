import { expect, it } from "vitest";
import { review } from "./question-review";
const a = {
  id: "1",
  category: "Quiz",
  difficulty: "easy",
  question_text: "Who wins?",
  correct_answer: "Blue",
  wrong_1: "Red",
  wrong_2: "Green",
  wrong_3: "Yellow",
  tts_path: "example",
};
it("flags competing keys on both matching prompts and preserves input", () => {
  const b = {
    ...a,
    id: "2",
    question_text: "WHO WINS",
    correct_answer: " RED ",
    tts_path: null,
    content_rating: "ma",
  };
  const { counts, flags } = review([a, b]);
  expect(counts).toEqual({ conflict: 2, repeat: 2, options: 1, long: 0, mature: 1, audio: 1 });
  expect(flags.get("1")).not.toContain("options");
  expect(b.correct_answer).toBe(" RED ");
});
it("keeps meaningful symbols distinct in answers", () =>
  expect(review([{ ...a, wrong_1: "C", wrong_2: "C++" }]).counts.options).toBe(0));
import { freshWording } from "./dedupe";
it("avoids replaying the same wording through another ID", () => {
  const twin = { ...a, id: "3", question_text: "WHO WINS!" };
  const other = { ...a, id: "4", question_text: "Which country?" };
  expect(freshWording([twin, other], [a])).toEqual([other]);
  expect(freshWording([twin], [a])).toEqual([twin]);
  expect(freshWording([a, twin], [])).toEqual([a]);
});
