import { it, expect } from "vitest";
import { drafts, matchesMoment } from "./booth-drafts";
import { LINES_ADULT } from "./host-persona.adult";
it("keeps all draft jokes out of the paid queue", () => {
  const lines = Object.values(drafts).flat();
  expect(new Set(lines).size).toBe(18);
  expect(lines.some((l) => Object.values(LINES_ADULT).flat().includes(l))).toBe(false);
});
it("excludes both adult libraries from clean auditions", () => {
  for (const path of [
    "persona/persona_all_wrong_1.mp3",
    "persona-adult-elf/persona_adult_all_wrong_2.mp3",
    "persona-adult-female/persona_adult_f_all_wrong_3.mp3",
  ]) {
    expect(matchesMoment(path, "all_wrong")).toBe(path.startsWith("persona/"));
    expect(matchesMoment(path, "all_correct")).toBe(false);
  }
});
