import { describe, it, expect } from "vitest";
import { selectBoothLines } from "./show-lines";
const row = (category: string, storage_path: string, label = "Nice timing.") => ({
  category,
  storage_path,
  label,
});
const library = [
  row("Persona", "persona/persona_intro_hype_0.mp3"),
  row("Persona Adult Elf", "persona-adult-elf/persona_adult_all_wrong_1.mp3"),
  row("Persona Adult Female", "persona-adult-female/persona_adult_f_split_correct_3.mp3"),
];
describe("Recorded host selection", () => {
  it("defaults to the standard channel", () =>
    expect(selectBoothLines(library, false).map((c) => c.voice)).toEqual(["standard"]));
  it("refuses adult channels even on a stale party request", () =>
    expect(selectBoothLines(library, true).map((c) => c.voice)).toEqual(["standard"]));
  it("rejects unrelated paths, named variants and unresolved tokens", () =>
    expect(
      selectBoothLines(
        [
          row("Persona", "music/no.mp3"),
          row("Persona", "persona/persona_intro_hype_1_n15.mp3"),
          row("Persona", "persona/persona_split_correct_1.mp3", "Hello {flirtName}"),
          row("Persona", "persona/persona_../other.mp3"),
        ],
        true,
      ),
    ).toHaveLength(0));
  it("limits each cue to five unique storage paths", () =>
    expect(
      new Set(
        selectBoothLines(
          Array.from({ length: 900 }, (_, i) =>
            row("Persona", "persona/persona_intro_hype_" + i + ".mp3"),
          ),
          false,
        ).map((c) => c.path),
      ).size,
    ).toBe(5));
});
it("reserves space for a new clean recording without mutating the room", () => {
  const rows = Array.from({ length: 100 }, (_, i) =>
    row("Persona", "persona/persona_intro_hype_" + i + ".mp3"),
  );
  rows.push(row("Persona", "persona/persona_intro_hype_91000.mp3", "A new joke."));
  expect(selectBoothLines(rows, true).some((x) => x.text === "A new joke.")).toBe(true);
});
